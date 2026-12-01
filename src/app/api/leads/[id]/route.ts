import { NextResponse } from "next/server";
import { PatchLeadSchema, type LeadRecord, type TraceEntry } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/supabase";
import { dispatchOutboundWebhook } from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("leads")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }
    if (!data) {
      return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    }

    return NextResponse.json({ lead: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load lead";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = PatchLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid update payload.",
        issues: parsed.error.issues,
      },
      { status: 400 }
    );
  }

  try {
    const { id } = await context.params;
    const supabase = getSupabaseAdmin();

    const { data: existingData, error: fetchErr } = await supabase
      .from("leads")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (fetchErr) throw new Error(fetchErr.message);
    if (!existingData) {
      return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    }

    const existing = existingData as LeadRecord;
    const mergedExtracted = parsed.data.extracted
      ? { ...existing.extracted, ...parsed.data.extracted }
      : existing.extracted;

    const nextStatus = parsed.data.status ?? existing.status;
    const nextReason =
      parsed.data.routing_reason ??
      (parsed.data.status === "APPROVED"
        ? "Manually approved by human reviewer."
        : parsed.data.status === "REJECTED"
        ? "Manually rejected by human reviewer."
        : existing.routing_reason);

    const reviewTrace: TraceEntry = {
      step: "human_review",
      status: "ok",
      timestamp: new Date().toISOString(),
      message: `Reviewer updated lead${
        parsed.data.status ? ` status to ${parsed.data.status}` : ""
      }${parsed.data.extracted ? " (edited extracted fields)" : ""}.`,
    };

    const nextTrace = [
      ...(Array.isArray(existing.trace) ? existing.trace : []),
      reviewTrace,
    ];

    const { data: updatedData, error: updateErr } = await supabase
      .from("leads")
      .update({
        status: nextStatus,
        routing_reason: nextReason,
        extracted: mergedExtracted,
        trace: nextTrace,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr || !updatedData) {
      throw new Error(updateErr?.message || "Failed to update lead");
    }

    let lead = updatedData as LeadRecord;

    // Trigger outbound webhook when manually APPROVED
    if (parsed.data.status === "APPROVED") {
      const delivery = await dispatchOutboundWebhook(lead);
      const traceWithHook = [...lead.trace, delivery.traceEntry];

      const { data: postHookData } = await supabase
        .from("leads")
        .update({
          webhook_status: delivery.webhook_status,
          webhook_last_response: delivery.webhook_last_response,
          trace: traceWithHook,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select("*")
        .single();

      if (postHookData) {
        lead = postHookData as LeadRecord;
      }
    }

    return NextResponse.json({ lead });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update lead";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

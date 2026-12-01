import { NextResponse } from "next/server";
import type { LeadRecord } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/supabase";
import { dispatchOutboundWebhook } from "@/lib/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const lead = existingData as LeadRecord;
    const delivery = await dispatchOutboundWebhook(lead);
    const updatedTrace = [
      ...(Array.isArray(lead.trace) ? lead.trace : []),
      {
        ...delivery.traceEntry,
        step: "outbound_webhook_retry",
      },
    ];

    const { data: updated, error: updateErr } = await supabase
      .from("leads")
      .update({
        webhook_status: delivery.webhook_status,
        webhook_last_response: delivery.webhook_last_response,
        trace: updatedTrace,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr || !updated) {
      throw new Error(updateErr?.message || "Failed to save retry result");
    }

    return NextResponse.json({ lead: updated });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to retry webhook";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

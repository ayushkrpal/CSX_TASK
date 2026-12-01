import { NextResponse } from "next/server";
import { LeadStatusEnum, type LeadRecord } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const supabase = getSupabaseAdmin();
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const searchParam = searchParams.get("search")?.trim().toLowerCase() || "";

    const { data, error } = await supabase
      .from("leads")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) {
      throw new Error(error.message);
    }

    const allLeads = (data || []) as LeadRecord[];

    const counts = {
      ALL: allLeads.length,
      AUTO_QUALIFIED: 0,
      NEEDS_REVIEW: 0,
      APPROVED: 0,
      REJECTED: 0,
    };

    const pendingWebhookCounts = {
      accepted: 0,
      review: 0,
      rejected: 0,
      total: 0,
    };

    for (const lead of allLeads) {
      if (lead.status in counts) {
        counts[lead.status] += 1;
      }
      if (lead.webhook_status !== "DELIVERED") {
        pendingWebhookCounts.total += 1;
        if (lead.status === "AUTO_QUALIFIED" || lead.status === "APPROVED") {
          pendingWebhookCounts.accepted += 1;
        } else if (lead.status === "NEEDS_REVIEW") {
          pendingWebhookCounts.review += 1;
        } else if (lead.status === "REJECTED") {
          pendingWebhookCounts.rejected += 1;
        }
      }
    }

    let filtered = allLeads;

    if (statusParam && statusParam !== "ALL") {
      const parsedStatus = LeadStatusEnum.safeParse(statusParam);
      if (!parsedStatus.success) {
        return NextResponse.json(
          { error: `Invalid status filter: ${statusParam}` },
          { status: 400 }
        );
      }
      filtered = filtered.filter((l) => l.status === parsedStatus.data);
    }

    if (searchParam) {
      filtered = filtered.filter((l) => {
        const haystack = [
          l.raw_text,
          l.source,
          l.external_id || "",
          l.routing_reason,
          l.extracted?.contact_name || "",
          l.extracted?.email || "",
          l.extracted?.company_name || "",
          l.extracted?.company_domain || "",
          l.extracted?.summary || "",
          l.extracted?.intent || "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(searchParam);
      });
    }

    return NextResponse.json({
      leads: filtered,
      counts,
      pendingWebhookCounts,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load leads";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

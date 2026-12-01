import type { LeadRecord, TraceEntry, WebhookDeliveryLog } from "./schemas";
import { assertSafePublicUrl } from "./security";
import { getSupabaseAdmin } from "./supabase";

const WEBHOOK_TIMEOUT_MS = 8000;

export async function getOutboundWebhookUrl(): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("app_settings")
    .select("outbound_webhook_url")
    .eq("id", "default")
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to read outbound webhook settings: ${error.message}`);
  }
  return data?.outbound_webhook_url || null;
}

export async function dispatchOutboundWebhook(lead: LeadRecord): Promise<{
  webhook_status: "NOT_SENT" | "DELIVERED" | "FAILED";
  webhook_last_response: WebhookDeliveryLog | null;
  traceEntry: TraceEntry;
}> {
  const startedAt = Date.now();
  const url = await getOutboundWebhookUrl();

  if (!url) {
    return {
      webhook_status: "NOT_SENT",
      webhook_last_response: null,
      traceEntry: {
        step: "outbound_webhook",
        status: "skipped",
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - startedAt,
        message: "No outbound webhook URL configured in settings.",
      },
    };
  }

  const attemptedAt = new Date().toISOString();
  const headline = `Qualified Lead (${lead.status}): ${
    lead.extracted.contact_name || "Unknown Contact"
  } — ${lead.extracted.company_name || "Unknown Company"} [${
    lead.extracted.intent
  } / ${lead.extracted.urgency}]`;

  const payload = {
    // Slack (`text`) & Discord (`content`) friendly fields alongside full structured lead JSON
    text: headline,
    content: headline,
    lead_id: lead.id,
    status: lead.status,
    source: lead.source,
    external_id: lead.external_id,
    extracted: lead.extracted,
    enrichment: lead.enrichment,
    routing_reason: lead.routing_reason,
    created_at: lead.created_at,
  };

  try {
    const safeUrl = await assertSafePublicUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

    try {
      const res = await fetch(safeUrl.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "LeadTriageWebhook/1.0",
        },
        signal: controller.signal,
        body: JSON.stringify(payload),
      });

      const rawBody = await res.text().catch(() => "");
      const truncatedBody = rawBody.slice(0, 500) || null;
      const delivered = res.status >= 200 && res.status < 300;

      const log: WebhookDeliveryLog = {
        url,
        status_code: res.status,
        response_body: truncatedBody,
        attempted_at: attemptedAt,
        error: delivered ? null : `Remote endpoint returned HTTP ${res.status}`,
      };

      return {
        webhook_status: delivered ? "DELIVERED" : "FAILED",
        webhook_last_response: log,
        traceEntry: {
          step: "outbound_webhook",
          status: delivered ? "ok" : "error",
          timestamp: new Date().toISOString(),
          duration_ms: Date.now() - startedAt,
          message: delivered
            ? `Delivered lead payload to outbound webhook (HTTP ${res.status}).`
            : `Outbound webhook failed with HTTP ${res.status}.`,
          details: { url, status_code: res.status },
        },
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === "AbortError"
          ? `Webhook request timed out after ${WEBHOOK_TIMEOUT_MS / 1000}s`
          : err.message
        : String(err);

    const log: WebhookDeliveryLog = {
      url,
      status_code: null,
      response_body: null,
      attempted_at: attemptedAt,
      error: message,
    };

    return {
      webhook_status: "FAILED",
      webhook_last_response: log,
      traceEntry: {
        step: "outbound_webhook",
        status: "error",
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - startedAt,
        message: `Outbound webhook error: ${message}`,
        details: { url },
      },
    };
  }
}

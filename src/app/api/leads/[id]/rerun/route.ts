import { NextResponse } from "next/server";
import type { EnrichmentResult, LeadRecord, TraceEntry } from "@/lib/schemas";
import { getSupabaseAdmin } from "@/lib/supabase";
import { extractLeadWithValidation } from "@/lib/extract";
import { enrichLeadLive } from "@/lib/enrich";
import { triageLeadDeterministically } from "@/lib/triage";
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

    if (fetchErr) {
      throw new Error(fetchErr.message);
    }
    if (!existingData) {
      return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    }

    const existing = existingData as LeadRecord;
    const trace: TraceEntry[] = [
      ...(Array.isArray(existing.trace) ? existing.trace : []),
      {
        step: "pipeline_rerun",
        status: "ok",
        timestamp: new Date().toISOString(),
        message: "Manual rerun triggered for lead extraction, enrichment, and triage.",
      },
    ];

    // 1. Re-run LLM Extraction
    const extractStart = Date.now();
    const extractionOutcome = await extractLeadWithValidation(
      existing.raw_text,
      existing.source
    );
    trace.push({
      step: "llm_extraction",
      status: extractionOutcome.failed
        ? "error"
        : extractionOutcome.retried
        ? "warn"
        : "ok",
      timestamp: new Date().toISOString(),
      duration_ms: Date.now() - extractStart,
      message: extractionOutcome.failed
        ? `LLM extraction failed after retry (${extractionOutcome.error}); using safe fallback.`
        : `Extracted structured fields via ${extractionOutcome.provider} (confidence ${(
            extractionOutcome.extracted.confidence_score * 100
          ).toFixed(0)}%).`,
      details: {
        provider: extractionOutcome.provider,
        retried: extractionOutcome.retried,
        intent: extractionOutcome.extracted.intent,
        missing_fields: extractionOutcome.extracted.missing_fields,
      },
    });

    // 2. Re-run Live External Enrichment
    const enrichStart = Date.now();
    let enrichment: EnrichmentResult;

    if (extractionOutcome.extracted.intent === "SPAM") {
      enrichment = {
        domain_valid: false,
        is_free_email: false,
        website_live: false,
        website_status_code: null,
        website_title: null,
        enrichment_errors: [
          "Enrichment skipped because lead was classified as SPAM.",
        ],
      };
      trace.push({
        step: "live_enrichment",
        status: "skipped",
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - enrichStart,
        message: "Skipped DNS/HTTP enrichment for SPAM lead.",
      });
    } else {
      enrichment = await enrichLeadLive(extractionOutcome.extracted);
      trace.push({
        step: "live_enrichment",
        status: enrichment.enrichment_errors.length > 0 ? "warn" : "ok",
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - enrichStart,
        message: `DNS MX valid: ${enrichment.domain_valid}, Free email: ${enrichment.is_free_email}, Website live: ${enrichment.website_live}${
          enrichment.website_status_code
            ? ` (HTTP ${enrichment.website_status_code})`
            : ""
        }.`,
        details: {
          domain_valid: enrichment.domain_valid,
          is_free_email: enrichment.is_free_email,
          website_live: enrichment.website_live,
          website_status_code: enrichment.website_status_code,
          website_title: enrichment.website_title,
          enrichment_errors: enrichment.enrichment_errors,
        },
      });
    }

    // 3. Re-run Deterministic Triage Routing
    const triageStart = Date.now();
    const decision = triageLeadDeterministically({
      extracted: extractionOutcome.extracted,
      enrichment,
      rawText: existing.raw_text,
      extractionFailed: extractionOutcome.failed,
    });
    trace.push({
      step: "deterministic_triage",
      status: "ok",
      timestamp: new Date().toISOString(),
      duration_ms: Date.now() - triageStart,
      message: `Assigned status ${decision.status}: ${decision.routing_reason}`,
    });

    const { data: updatedData, error: updateErr } = await supabase
      .from("leads")
      .update({
        status: decision.status,
        routing_reason: decision.routing_reason,
        extracted: extractionOutcome.extracted,
        enrichment,
        trace,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr || !updatedData) {
      throw new Error(updateErr?.message || "Failed to update lead after rerun.");
    }

    let lead = updatedData as LeadRecord;

    // 4. Fire outbound webhook automatically if rerun qualified the lead
    if (decision.status === "AUTO_QUALIFIED") {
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

    return NextResponse.json({
      lead,
      extraction_failed: extractionOutcome.failed,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to rerun lead pipeline";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { enrichLeadLive } from "./enrich";
import { extractLeadWithValidation } from "./extract";
import type {
  EnrichmentResult,
  IngestRequest,
  LeadRecord,
  TraceEntry,
} from "./schemas";
import { normalizeAndHash } from "./security";
import { getSupabaseAdmin } from "./supabase";
import { triageLeadDeterministically } from "./triage";
import { dispatchOutboundWebhook } from "./webhook";

export interface IngestPipelineResult {
  lead_id: string;
  status: "AUTO_QUALIFIED" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED";
  extracted: LeadRecord["extracted"];
  enrichment: LeadRecord["enrichment"];
  routing_reason: string;
  duplicate: boolean;
  webhook_status: LeadRecord["webhook_status"];
}

export async function runLeadPipeline(
  input: IngestRequest
): Promise<IngestPipelineResult> {
  const supabase = getSupabaseAdmin();
  const trace: TraceEntry[] = [];
  const startedAt = Date.now();

  const contentHash = normalizeAndHash(input.raw_text);

  trace.push({
    step: "ingest_received",
    status: "ok",
    timestamp: new Date().toISOString(),
    message: `Received lead from source "${input.source}" (${input.raw_text.length} characters).`,
    details: {
      source: input.source,
      external_id: input.external_id ?? null,
      content_hash: contentHash.slice(0, 12),
    },
  });

  // 1. Deduplication check
  const { data: existingLead, error: dupErr } = await supabase
    .from("leads")
    .select("*")
    .eq("content_hash", contentHash)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (dupErr) {
    throw new Error(`Database error during deduplication check: ${dupErr.message}`);
  }

  if (existingLead) {
    const existing = existingLead as LeadRecord;
    const updatedTrace: TraceEntry[] = [
      ...(Array.isArray(existing.trace) ? existing.trace : []),
      {
        step: "deduplication_hit",
        status: "warn",
        timestamp: new Date().toISOString(),
        duration_ms: Date.now() - startedAt,
        message: `Duplicate submission detected from source "${input.source}". Returned existing lead without re-running LLM or re-firing webhook.`,
      },
    ];

    await supabase
      .from("leads")
      .update({
        trace: updatedTrace,
        is_duplicate: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id);

    return {
      lead_id: existing.id,
      status: existing.status,
      extracted: existing.extracted,
      enrichment: existing.enrichment,
      routing_reason: existing.routing_reason,
      duplicate: true,
      webhook_status: existing.webhook_status,
    };
  }

  // 2. Structured LLM Extraction + Zod Validation
  const extractStart = Date.now();
  const extractionOutcome = await extractLeadWithValidation(
    input.raw_text,
    input.source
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
      : extractionOutcome.retried
      ? `LLM extraction succeeded on retry via ${extractionOutcome.provider}.`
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

  // 2.5 Fuzzy Deduplication (same normalized email + intent within 24 hours)
  const normalizedEmail = extractionOutcome.extracted.email
    ?.trim()
    .toLowerCase();

  if (
    !extractionOutcome.failed &&
    normalizedEmail &&
    extractionOutcome.extracted.intent !== "SPAM"
  ) {
    const windowStartIso = new Date(
      Date.now() - 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: fuzzyMatch, error: fuzzyErr } = await supabase
      .from("leads")
      .select("*")
      .gte("created_at", windowStartIso)
      .ilike("extracted->>email", normalizedEmail)
      .eq("extracted->>intent", extractionOutcome.extracted.intent)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!fuzzyErr && fuzzyMatch) {
      const existing = fuzzyMatch as LeadRecord;
      const updatedTrace: TraceEntry[] = [
        ...(Array.isArray(existing.trace) ? existing.trace : []),
        {
          step: "fuzzy_deduplication_hit",
          status: "warn",
          timestamp: new Date().toISOString(),
          duration_ms: Date.now() - startedAt,
          message: `Fuzzy duplicate detected (matched email "${normalizedEmail}" + intent "${extractionOutcome.extracted.intent}" within 24h from source "${input.source}"). Returned existing lead without re-enrichment or duplicate webhook.`,
          details: {
            matched_email: normalizedEmail,
            matched_intent: extractionOutcome.extracted.intent,
            incoming_source: input.source,
          },
        },
      ];

      await supabase
        .from("leads")
        .update({
          trace: updatedTrace,
          is_duplicate: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);

      return {
        lead_id: existing.id,
        status: existing.status,
        extracted: existing.extracted,
        enrichment: existing.enrichment,
        routing_reason: existing.routing_reason,
        duplicate: true,
        webhook_status: existing.webhook_status,
      };
    }
  }

  // 3. Live External Enrichment (skip for clear SPAM to avoid hitting malicious links)
  const enrichStart = Date.now();
  let enrichment: EnrichmentResult;

  if (extractionOutcome.extracted.intent === "SPAM") {
    enrichment = {
      domain_valid: false,
      is_free_email: false,
      website_live: false,
      website_status_code: null,
      website_title: null,
      enrichment_errors: ["Enrichment skipped because lead was classified as SPAM."],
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

  // 4. Deterministic Triage Routing
  const triageStart = Date.now();
  const decision = triageLeadDeterministically({
    extracted: extractionOutcome.extracted,
    enrichment,
    rawText: input.raw_text,
    extractionFailed: extractionOutcome.failed,
  });

  trace.push({
    step: "deterministic_triage",
    status: "ok",
    timestamp: new Date().toISOString(),
    duration_ms: Date.now() - triageStart,
    message: `Assigned status ${decision.status}: ${decision.routing_reason}`,
  });

  // 5. Persist lead in Supabase
  const { data: inserted, error: insertErr } = await supabase
    .from("leads")
    .insert({
      source: input.source,
      external_id: input.external_id ?? null,
      raw_text: input.raw_text,
      content_hash: contentHash,
      status: decision.status,
      routing_reason: decision.routing_reason,
      extracted: extractionOutcome.extracted,
      enrichment,
      trace,
      webhook_status: "NOT_SENT",
      webhook_last_response: null,
      is_duplicate: false,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    throw new Error(`Failed to persist lead in database: ${insertErr?.message}`);
  }

  let lead = inserted as LeadRecord;

  // 6. Auto-dispatch outbound webhook if AUTO_QUALIFIED
  if (lead.status === "AUTO_QUALIFIED") {
    const delivery = await dispatchOutboundWebhook(lead);
    const updatedTrace = [...lead.trace, delivery.traceEntry];

    const { data: updated } = await supabase
      .from("leads")
      .update({
        webhook_status: delivery.webhook_status,
        webhook_last_response: delivery.webhook_last_response,
        trace: updatedTrace,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id)
      .select("*")
      .single();

    if (updated) {
      lead = updated as LeadRecord;
    }
  }

  return {
    lead_id: lead.id,
    status: lead.status,
    extracted: lead.extracted,
    enrichment: lead.enrichment,
    routing_reason: lead.routing_reason,
    duplicate: false,
    webhook_status: lead.webhook_status,
  };
}

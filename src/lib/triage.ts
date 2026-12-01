import type { EnrichmentResult, ExtractedLead } from "./schemas";

export interface TriageDecision {
  status: "AUTO_QUALIFIED" | "NEEDS_REVIEW" | "REJECTED";
  routing_reason: string;
}

function isLikelyGibberish(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (trimmed.length < 8) return true;
  const alphaChars = (trimmed.match(/[a-zA-Z]/g) || []).length;
  if (alphaChars < 4) return true;
  const words = trimmed.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length < 2) return true;
  return false;
}

export function triageLeadDeterministically(params: {
  extracted: ExtractedLead;
  enrichment: EnrichmentResult;
  rawText: string;
  extractionFailed: boolean;
}): TriageDecision {
  const { extracted, enrichment, rawText, extractionFailed } = params;

  // Safe fallback: never silently drop or reject a lead if LLM extraction itself failed
  if (extractionFailed) {
    return {
      status: "NEEDS_REVIEW",
      routing_reason:
        "LLM extraction failed validation or timed out; routed to human review to prevent lead loss.",
    };
  }

  // 1. REJECTED rules
  if (extracted.intent === "SPAM") {
    return {
      status: "REJECTED",
      routing_reason:
        "Classified as SPAM or promotional/irrelevant content with no actionable business request.",
    };
  }

  if (
    extracted.intent === "UNKNOWN" &&
    !extracted.email &&
    !extracted.company_name &&
    isLikelyGibberish(rawText)
  ) {
    return {
      status: "REJECTED",
      routing_reason:
        "Input appears to be gibberish or lacks any actionable business request.",
    };
  }

  // 2. Check AUTO_QUALIFIED conditions
  const isCommercialIntent =
    extracted.intent === "SALES" || extracted.intent === "PARTNERSHIP";
  const hasHighConfidence = extracted.confidence_score >= 0.75;
  const hasContactInfo = Boolean(extracted.email || extracted.contact_name);
  const hasVerifiedBusinessEmail =
    Boolean(extracted.email) &&
    !enrichment.is_free_email &&
    enrichment.domain_valid;
  const hasVerifiedWebsite = enrichment.website_live;

  // Legitimate inquiries from free email domains (e.g., gmail.com) always go to NEEDS_REVIEW
  if (
    isCommercialIntent &&
    hasHighConfidence &&
    hasContactInfo &&
    !enrichment.is_free_email &&
    (hasVerifiedBusinessEmail || hasVerifiedWebsite)
  ) {
    const verificationDetail = [
      hasVerifiedBusinessEmail ? "verified business email (valid MX)" : null,
      hasVerifiedWebsite
        ? `live company website (HTTP ${enrichment.website_status_code})`
        : null,
    ]
      .filter(Boolean)
      .join(" and ");

    return {
      status: "AUTO_QUALIFIED",
      routing_reason: `${extracted.intent} intent with ${(
        extracted.confidence_score * 100
      ).toFixed(0)}% confidence, contact info present, and ${verificationDetail}.`,
    };
  }

  // 3. NEEDS_REVIEW with exact diagnostic reasons
  const reasons: string[] = [];

  if (extracted.intent === "SUPPORT") {
    reasons.push("classified as SUPPORT inquiry");
  } else if (extracted.intent === "UNKNOWN") {
    reasons.push("unclear intent (UNKNOWN)");
  }

  if (!hasHighConfidence) {
    reasons.push(
      `confidence score ${(extracted.confidence_score * 100).toFixed(
        0
      )}% is below 75% threshold`
    );
  }

  if (!hasContactInfo) {
    reasons.push("missing contact information");
  }

  if (enrichment.is_free_email) {
    reasons.push("sender uses a free/personal email domain");
  }

  if (!hasVerifiedBusinessEmail && !hasVerifiedWebsite) {
    reasons.push(
      "could not verify a business email domain (MX) or live company website"
    );
  }

  return {
    status: "NEEDS_REVIEW",
    routing_reason: `Routed to human review: ${
      reasons.length > 0 ? reasons.join("; ") : "did not meet auto-qualification criteria"
    }.`,
  };
}

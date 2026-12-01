# Architecture & Engineering Decisions (`DECISIONS.md`)

## 1. Architecture Overview

The application is a unified **Next.js 15 (App Router, TypeScript)** deployment on **Vercel Free Tier**, backed by **Supabase PostgreSQL** and **Gemini Flash / Groq Free Tier**:

```
[UI Form / Bulk CSV / External POST /api/ingest]
        │
        ▼
  1. Zod Input Validation & SHA-256 Deduplication (Supabase)
        │
        ▼
  2. LLM Extraction (JSON Mode + Model Fallback Chain + Zod Validation + Retry/Fallback)
        │
        ▼
  3. Live Enrichment (Node dns.resolveMx + SSRF-safe 5s HTTP <title> check)
        │
        ▼
  4. Deterministic Triage Engine (AUTO_QUALIFIED | NEEDS_REVIEW | REJECTED)
        │
        ▼
  5. PostgreSQL Persistence + Execution Trace + Outbound Webhook (webhook.site / Discord / Slack)
```

**Why Next.js + Vercel + Supabase:** Avoids Render's 15-minute free-tier cold-start sleep, eliminates frontend/backend CORS complexity, keeps all secrets server-side, and provides native Node.js `dns/promises` for real MX lookups. I intentionally kept routing **deterministic in TypeScript** rather than using an agentic framework (e.g., LangGraph), because triage is a linear flow where routing must be 100% auditable and predictable.

---

## 2. The Four Core Design Decisions

### A. Batch CSV Concurrency & Rate Limits
- **Decision:** Client-orchestrated worker pool (`CONCURRENCY = 2`, `450ms` inter-row pacing) sending validated rows individually to `POST /api/ingest` (capped at 100 rows / 2MB).
- **Why:** Processing 25–50 LLM + DNS + HTTP lookups inside one serverless request risks Vercel's 60s timeout and free-tier LLM RPM limits. A 2-worker paced queue avoids timeouts, streams live per-row status, and **isolates malformed/empty rows** cleanly without aborting the batch.

### B. Deduplication Strategy (Two-Stage: Exact + Fuzzy)
- **Stage 1 (Exact):** Compute a **SHA-256 hash** of normalized `raw_text` (`trim().toLowerCase().replace(/\s+/g, " ")`) and check the indexed `content_hash` column *before* calling the LLM (zero LLM spend on retries/double-clicks/re-uploaded CSVs).
- **Stage 2 (Fuzzy):** After LLM extraction, check for an existing non-spam lead with the same `(lowercased email, intent)` within the last **24 hours**. If matched, return the existing lead (`200 OK`, `duplicate: true`), append `fuzzy_deduplication_hit` to its trace, and skip re-enrichment and duplicate outbound webhooks—while still allowing a different intent (e.g., `SUPPORT` vs `SALES`) from the same sender.

### C. LLM Reliability & Zero Hallucination
- **Decision:** Enforce JSON mode (`responseMimeType: "application/json"`), strip markdown fences, normalize `"N/A"`/`""` to `null`, deterministically recompute `missing_fields`, and validate strictly with **Zod**.
- **Recovery:** Uses an ordered **model fallback chain** (configured Gemini model → Flash-Lite/Flash fallbacks → optional Groq failover) plus a validation-error retry. If all attempts fail or time out (12s `AbortController`), the lead is **never dropped**—a safe fallback (`intent: "UNKNOWN"`, `confidence_score: 0`) is persisted and routed to `NEEDS_REVIEW`.

### D. API Security & Input Hardening
- **Secrets & DB:** `GEMINI_API_KEY`, `GROQ_API_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are strictly server-only; Supabase RLS is enabled with no permissive `anon` policies.
- **Input Limits:** `raw_text` is capped at 15,000 chars; invalid JSON or missing/empty/non-string `raw_text` returns `400 Bad Request`.
- **SSRF Protection:** Both live website enrichment and outbound webhook settings/dispatch pass through `assertSafePublicUrl()`, restricting protocols to `http:`/`https:`, resolving DNS (`dns.lookup(..., { all: true })`), and blocking loopback, private, CGNAT, and cloud metadata (`169.254.169.254`) IPs across manual redirect hops (max 3 hops, 5s timeout, 64KB HTML cap).

---

## 3. Real Bugs Encountered & Fixed

1. **Supabase `service_role` Grants & Single-Model Fragility (`df22a33`):** Enabling RLS on fresh Supabase tables without explicit `GRANT ALL ON TABLE ... TO service_role` caused server-side permission errors, and hardcoding a single Gemini model caused failures when a free-tier model hit quota or availability limits. **Fix:** Added explicit `service_role` schema/table grants in `supabase/migrations/001_init.sql` and implemented a multi-model Gemini fallback chain (with optional Groq failover) in `src/lib/extract.ts`.
2. **Strict Confidence Coercion (`TS18046` & Model Drift):** Raw LLM output occasionally returned percentages (`92`) or `"N/A"` strings. **Fix:** Narrowed numeric coercion in `normalizeRawExtraction()`, scaled `1..100` to `0..1`, and normalized sentinel strings to `null` before Zod validation.

---

## 4. What I Would Harden Next (With 2 Additional Weeks)

1. **Durable Background Queue:** Move CSV batches and webhook retries onto Upstash QStash or Supabase `pgmq` with exponential backoff so jobs survive tab closes.
2. **Per-IP Rate Limiting & Signed Webhooks:** Add sliding-window rate limiting (Upstash Redis) on `POST /api/ingest` and HMAC signatures (`X-LeadTriage-Signature`) on outbound webhooks.
3. **CRM / MCP Integrations & Agentic RAG:** Add `pgvector` RAG against internal ICP/pricing docs for grounded scoring/replies, and connect CRM/Slack MCP servers.
4. **Automated CI Tests:** Add Vitest unit tests (triage rules, SSRF ranges, Zod normalization) and Playwright E2E tests in GitHub Actions.

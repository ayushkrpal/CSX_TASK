# Architecture & Engineering Decisions (`DECISIONS.md`)

## 1. Architecture Overview

The application is built as a unified **Next.js 15 (App Router, TypeScript)** deployment on **Vercel Free Tier** backed by **Supabase PostgreSQL** and **Gemini Flash / Groq Free Tier**:

```
[UI Form / Bulk CSV / External POST /api/ingest]
        │
        ▼
  1. Zod Input Validation & SHA-256 Deduplication (Supabase)
        │
        ▼
  2. LLM Structured Extraction (JSON Mode + Zod Validation + Retry/Fallback)
        │
        ▼
  3. Live Enrichment (Node dns.resolveMx + SSRF-safe 5s HTTP <title> check)
        │
        ▼
  4. Deterministic Triage Engine (AUTO_QUALIFIED | NEEDS_REVIEW | REJECTED)
        │
        ▼
  5. PostgreSQL Persistence + Execution Trace + Auto Outbound Webhook
```

**Why Next.js + Vercel + Supabase:** Avoids Render's 15-minute free-tier cold-start sleep, eliminates frontend/backend CORS complexity, keeps all secrets strictly in server-side Node.js routes, and gives native access to `node:dns/promises` for real MX lookups.

---

## 2. The Four Core Design Decisions

### A. Batch CSV Concurrency & Rate Limits
- **Decision:** Client-orchestrated worker pool (`CONCURRENCY = 2`, `450ms` inter-row pacing) sending validated rows individually to `POST /api/ingest`, capped at 100 rows / 2MB.
- **Why:** Processing 25–50 LLM + DNS + HTTP lookups inside a single serverless HTTP request risks hitting Vercel's 60s function timeout and free-tier LLM RPM limits. A 2-worker paced queue keeps throughput smooth, updates a live per-row progress bar in real time, and **isolates malformed/empty rows** (flagging them inline without aborting the rest of the CSV).

### B. Deduplication Strategy
- **Decision:** Compute a deterministic **SHA-256 hash** of normalized `raw_text` (`trim().toLowerCase().replace(/\s+/g, " ")`) and query the indexed `content_hash` column before invoking the LLM.
- **Why:** Prevents accidental double-clicks, duplicate webhook retries, or re-uploaded CSVs from burning free-tier LLM tokens, polluting the triage queue, or double-firing outbound webhooks. On a duplicate hit, the pipeline appends a `deduplication_hit` event to the existing lead's audit trace and returns the existing record with `duplicate: true` (`200 OK`).

### C. LLM Reliability & Zero Hallucination
- **Decision:** Enforce JSON mode (`responseMimeType: "application/json"`), strip accidental markdown fences, normalize `"N/A"`/`""` to `null`, recompute `missing_fields`, and validate strictly with **Zod**.
- **Recovery:** If parsing or Zod validation fails, the extractor retries once with the exact validation error appended. If both attempts fail or the provider times out (12s `AbortController`), the lead is **never dropped**—a safe fallback object (`intent: "UNKNOWN"`, `confidence_score: 0`) is persisted and deterministically routed to `NEEDS_REVIEW` with the error logged in `trace`.

### D. API Security & Input Hardening
- **Secrets:** `GEMINI_API_KEY`, `GROQ_API_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are strictly server-only; Supabase RLS is enabled with no permissive anon policies.
- **Input Limits:** `raw_text` is capped at 15,000 chars; invalid JSON or non-string/empty `raw_text` returns `400 Bad Request`.
- **SSRF Protection:** Both live website enrichment and outbound webhook settings/dispatch pass through `assertSafePublicUrl()`, which restricts protocols to `http:`/`https:`, blocks `localhost`/`*.local`/`*.internal`, resolves DNS via `dns.lookup(..., { all: true })`, and rejects any IPv4/IPv6 private, loopback, CGNAT, or cloud metadata (`169.254.169.254`) ranges—including across manual HTTP redirect hops (max 3 hops, max 64KB HTML read).

---

## 3. Real Bug Encountered & Fixed

- **Bug:** During initial TypeScript strict compilation (`tsc --noEmit`), `normalizeRawExtraction()` in `src/lib/extract.ts` performed numeric range checks (`confidence > 1 && confidence <= 100`) on a variable inferred as `unknown` after string-to-number coercion, causing a strict-mode compile failure (`TS18046`). Additionally, raw LLM responses occasionally returned `"N/A"` or percentage values like `92` instead of `0.92`, which would falsely fail Zod's `0..1` bounds check.
- **Fix:** Explicitly narrowed `confidence` with an explicit `typeof confidence === "number"` guard, scaled `1..100` percentages down to `0..1` before clamping, and normalized sentinel strings (`"null"`, `"N/A"`, `"none"`) to `null` while deterministically recomputing `missing_fields` prior to Zod validation.

---

## 4. What I Would Harden Next (With 2 Additional Weeks)

1. **Durable Background Queue:** Move bulk CSV processing and webhook retries onto a persistent queue (e.g., Upstash QStash or Supabase `pgmq`) with exponential backoff so batches survive browser tab closes.
2. **Per-IP Rate Limiting & Abuse Controls:** Add sliding-window rate limiting (Upstash Redis) on `POST /api/ingest` to protect free-tier LLM quotas on an open-access endpoint.
3. **Fuzzy Deduplication & CRM Sync:** Detect near-duplicate leads by `(normalized_email, intent)` within a 24-hour window and add signed HMAC headers (`X-LeadTriage-Signature`) on outbound webhooks.
4. **Automated Test Suite:** Add Vitest unit tests for deterministic triage rules, SSRF IP ranges, and Zod normalization edge cases plus Playwright E2E tests in CI.

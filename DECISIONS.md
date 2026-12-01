# Architecture & Engineering Decisions (`DECISIONS.md`)

## 1. Architecture Overview

**LeadFlow** is a unified **Next.js 15 (App Router, TypeScript)** deployment on **Vercel Free Tier**, backed by **Supabase PostgreSQL** and **Gemini Flash / Groq Free Tier**:

```mermaid
flowchart LR
    In["UI Form / CSV / POST /api/ingest"] --> V["Zod + SHA-256 Dedup"]
    V --> LLM["LLM Fallback Chain + Zod"]
    LLM --> FD["24h Fuzzy Dedup"]
    FD --> E["Live MX + SSRF HTTP"]
    E --> T["Deterministic Triage"]
    T --> DB["Supabase + Trace"]
    T --> WH["Outbound Webhook"]
    DB --> UI["Review / Rerun UI"]
```

**Why Next.js + Vercel + Supabase:** Avoids Render's 15-minute free-tier cold starts, keeps all API keys strictly server-side, and provides native Node.js `dns/promises` for real MX lookups. Triage routing is intentionally **deterministic TypeScript** (not an agentic framework like LangGraph) so every routing decision is 100% auditable and predictable.

---

## 2. The Four Core Design Decisions

- **A. Batch CSV Concurrency & Rate Limits:** Client-orchestrated worker pool (`CONCURRENCY = 2`, `450ms` pacing, capped at 100 rows / 2MB) sending validated rows individually to `POST /api/ingest`. Processing 25–50 LLM + DNS + HTTP calls inside one serverless request risks Vercel's 60s timeout and free-tier RPM limits; per-row calls stream live progress and **isolate malformed/empty rows** without aborting the batch.
- **B. Two-Stage Deduplication (Exact + Fuzzy):**
  - *Stage 1 (Exact):* SHA-256 hash of normalized `raw_text` checked against indexed `content_hash` **before** calling the LLM (zero LLM spend on retries or re-uploaded CSVs).
  - *Stage 2 (Fuzzy):* Post-extraction check for an existing non-spam lead with the same `(lowercased email, intent)` within **24 hours**. Returns `200 OK` (`duplicate: true`), logs `fuzzy_deduplication_hit`, and skips duplicate enrichment/webhooks while allowing distinct intents (e.g., `SUPPORT` vs `SALES`) from the same sender.
- **C. LLM Reliability & Zero-Drop Recovery:** Enforces JSON mode, strips markdown fences, normalizes `"N/A"`/`""` to `null`, recomputes `missing_fields`, and validates with **Zod**. Uses an ordered **Gemini model fallback chain** (`gemini-3.5-flash-lite` → `3.5-flash` → `3.1-flash-lite` → `flash-latest`) plus optional **Groq** failover and a schema-error retry. If all providers fail or time out (`12s`), a safe fallback persists the lead to `NEEDS_REVIEW` (`intent: "UNKNOWN"`, `confidence_score: 0`). Operators can separate **LLM API Error** leads in the **Sort Needs Review** modal and recover them in-place via `POST /api/leads/[id]/rerun` (individual **Rerun** or paced **Rerun All**).
- **D. API Security & Input Hardening:** All LLM and Supabase `service_role` keys are server-only; Supabase RLS is enabled with no permissive `anon` policies. `raw_text` is capped at 15,000 characters (`400 Bad Request` on invalid input). Both website enrichment and outbound webhook settings/dispatch pass through `assertSafePublicUrl()`, restricting schemes to `http:`/`https:`, resolving DNS (`dns.lookup(..., { all: true })`), and blocking loopback, private, CGNAT, and cloud metadata (`169.254.169.254`) IPs across manual redirect hops (max 3 hops, `5s` timeout, `64KB` HTML cap).

---

## 3. Real Bugs & Failure Modes Encountered and Fixed

1. **Supabase `service_role` RLS Grants & Model Availability (`df22a33`):** Enabling RLS on fresh Supabase tables without explicit `GRANT ALL ... TO service_role` caused permission failures, and pinning one Gemini model broke on quota exhaustion. **Fix:** Added explicit `service_role` grants in `001_init.sql` and built the multi-model fallback chain + Groq failover in `src/lib/extract.ts`.
2. **Cloudflare Interstitial Titles & Live `HTTP 429` Burst (`0a26c19`, `453b99e`):** Live enrichment on bot-protected domains captured `"Just a moment..."` as `website_title`, and a 100-request concurrency stress test triggered 45 upstream Gemini `HTTP 429` fallbacks (`100/100` persisted with `0` crashes). **Fix:** Filtered bot-challenge titles with `og:title` fallback, and added the **Sort Needs Review** breakdown modal plus in-place `POST /api/leads/[id]/rerun` recovery.

---

## 4. What I Would Harden Next (With 2 Additional Weeks)

1. **Durable Background Queue:** Move CSV batches, `Rerun All`, and webhook retries onto Upstash QStash or Supabase `pgmq` with exponential backoff so jobs survive tab closes.
2. **Per-IP Rate Limiting & Signed Webhooks:** Add Upstash Redis sliding-window rate limiting on `POST /api/ingest`, fail-fast circuit breaking on upstream `429`s, and HMAC signatures (`X-LeadFlow-Signature`) on outbound webhooks.
3. **Automated CI & Evaluation Suite:** Add Vitest unit tests (triage rules, SSRF IP ranges, Zod normalization) and Playwright E2E regression tests in GitHub Actions.

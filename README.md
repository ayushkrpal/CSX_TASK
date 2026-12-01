# Messy Lead Intake & Triage Pipeline

A standalone, open-access B2B lead intake, enrichment, and deterministic triage web application built with **Next.js (App Router, TypeScript)**, **Supabase (PostgreSQL)**, **Zod**, and **Gemini / Groq Free-Tier LLMs**.

## Features

- **Multi-Channel Ingestion (No Login Required):**
  - **Single-Lead Form** with 3 clickable sample presets (High-Intent B2B, Incomplete Free-Email, Spam).
  - **Bulk CSV Upload** (`source`, `raw_text`, optional `external_id`) with header validation, controlled concurrency (2 parallel + 450ms pacing), live progress bar, and per-row error isolation.
  - **Public REST Webhook** (`POST /api/ingest`) returning strict JSON responses and `400 Bad Request` on invalid input.
- **Structured LLM Extraction & Strict Validation:** Extracts contact, company, intent, urgency, budget, summary, confidence score, and `missing_fields` with zero hallucination, Zod validation, automatic retry on malformed JSON, and safe fallback to `NEEDS_REVIEW`.
- **Live External Enrichment:** Real-time `dns.resolveMx` verification, free-email detection, and SSRF-protected live HTTP website check (5s timeout, HTTP status code, `<title>` extraction, graceful degradation).
- **Deterministic Triage Routing & Human Review:** Backend rule engine routes leads to `AUTO_QUALIFIED`, `NEEDS_REVIEW`, or `REJECTED`. Reviewers can edit `NEEDS_REVIEW` leads and click **Approve** or **Reject**.
- **Configurable Outbound Webhook & Audit Trace:** Auto-POSTs structured lead JSON on `AUTO_QUALIFIED` or manual `APPROVED` (compatible with `webhook.site`, Slack, Discord), logs delivery status, supports **Retry Webhook**, persists all leads in PostgreSQL, reveals full step-by-step **Execution Traces**, and exports the active filtered view to CSV.

---

## Testing the Public Webhook (`POST /api/ingest`)

- **Live Dashboard:** https://csx-task.vercel.app
- **Live Public Webhook Endpoint:** `https://csx-task.vercel.app/api/ingest`

```bash
curl -X POST https://csx-task.vercel.app/api/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "source": "email",
    "raw_text": "Hey team, I am Rohan from Linear (rohan@linear.app). Looking to automate our invoice processing ASAP. Budget around $8k, need something live next month."
  }'
```

### Error Validation Example (`400 Bad Request`)

```bash
curl -i -X POST https://csx-task.vercel.app/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"source": "email", "raw_text": "   "}'
```

---

## Local Development Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` and fill in your free-tier keys:
   ```bash
   cp .env.example .env.local
   ```
   Required variables:
   - `SUPABASE_URL` — Your Supabase project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — Your Supabase service role key (server-side only)
   - `GEMINI_API_KEY` (and/or `GROQ_API_KEY`) — Free-tier LLM API key
3. **Apply the database schema:**
   Run [supabase/migrations/001_init.sql](./supabase/migrations/001_init.sql) in your Supabase SQL Editor.
4. **Run locally:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Deployment (Vercel Free Tier)

1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com).
3. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` (or `GROQ_API_KEY`) in **Project Settings → Environment Variables**.
4. Deploy — both the dashboard and `POST /api/ingest` go live immediately with no login screen.

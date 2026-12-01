# LeadFlow — Messy Lead Intake & Triage Pipeline

A standalone, open-access B2B lead intake, live enrichment, and deterministic triage platform built with **Next.js 15 (App Router, TypeScript)**, **Tailwind CSS v4**, **Zod**, **Supabase (PostgreSQL)**, and **Gemini / Groq Free-Tier LLMs**.

- **Live Dashboard (No Login Required):** [https://leadflow-ayushkrpal.vercel.app](https://leadflow-ayushkrpal.vercel.app)
- **Live Public Webhook Endpoint:** `POST https://leadflow-ayushkrpal.vercel.app/api/ingest`
- **Architecture & Trade-Offs:** [DECISIONS.md](./DECISIONS.md)

---

## End-to-End Pipeline Architecture

```mermaid
flowchart TD
    A["Multi-Channel Intake<br/>Single Form + Voice | Bulk CSV | POST /api/ingest"] --> B["Zod Input Validation<br/>400 Bad Request on invalid raw_text"]
    B --> C{"Stage 1: Exact Dedup<br/>SHA-256 content_hash"}
    C -- "Hit" --> C1["Return Existing Lead 200 OK<br/>Zero LLM Spend + Log Trace"]
    C -- "Miss" --> D["LLM Extraction + Zod Schema<br/>Gemini Fallback Chain -> Groq -> Safe Fallback"]
    D --> E{"Stage 2: 24h Fuzzy Dedup<br/>email + intent"}
    E -- "Hit" --> E1["Return Existing Lead 200 OK<br/>Skip Re-Enrichment & Webhook"]
    E -- "Miss" --> F["Live External Enrichment<br/>DNS/MX + Free Email + SSRF-Safe 5s HTTP Title"]
    F --> G["Deterministic Triage Engine<br/>Pure TypeScript Rules"]
    G --> H1["AUTO_QUALIFIED"]
    G --> H2["NEEDS_REVIEW"]
    G --> H3["REJECTED"]
    H1 --> I["Supabase PostgreSQL + Execution Trace"]
    H2 --> I
    H3 --> I
    H1 --> J["Outbound Webhook<br/>webhook.site | Discord | Slack"]
    H2 --> K["Human Review & LLM Error Rerun<br/>Edit -> Approve / Reject | Rerun / Rerun All"]
    K -- "Approved / Qualified" --> J
```

---

## Key Features

### 1. Multi-Channel Ingestion (Open Access)
- **Single-Lead Web Form:** Paste unstructured text, pick a channel (`Email`, `Contact Form`, `Direct Message`, `Transcript`), use **3 clickable sample presets**, or dictate with free browser **Voice Input** (Web Speech API).
- **Bulk CSV Upload:** Accepts `.csv` files (`source`, `raw_text`, optional `external_id`) with header validation, 2MB / 100-row caps, downloadable sample CSV, controlled concurrency (`2` parallel workers + `450ms` pacing), live progress bar, and **per-row error isolation** so malformed rows never abort the batch.
- **Public REST Webhook (`POST /api/ingest`):** CORS-enabled endpoint returning the strict response schema (`201 Created` / `200 OK` on duplicate) and `400 Bad Request` JSON on missing, empty, oversized, or non-string `raw_text`.

### 2. Structured LLM Extraction & Zero Hallucination
- Extracts `contact_name`, `email`, `company_name`, `company_domain`, `intent`, `urgency`, `budget`, `summary`, `confidence_score`, and `missing_fields` in JSON mode.
- **Strict Zod Validation:** Normalizes sentinel strings (`"N/A"`, `""`) to `null`, recomputes `missing_fields` deterministically, and retries once on malformed JSON.
- **Resilient Fallback Chain:** Automatically steps through configured Gemini models (`gemini-3.5-flash-lite` → `gemini-3.5-flash` → `gemini-3.1-flash-lite` → `gemini-flash-latest`) and optional **Groq** failover. If all providers rate-limit or time out (`12s`), the lead is **never dropped** — a safe fallback routes it to `NEEDS_REVIEW`.

### 3. Live External Enrichment & SSRF Protection
- **Real DNS/MX Verification:** Server-side `dns.resolveMx()` checks whether the sender's email domain accepts mail, alongside free-email detection (`gmail.com`, `yahoo.com`, `outlook.com`, etc.).
- **SSRF-Safe Live Website Check:** Validates resolved IPs against private, loopback, CGNAT, and cloud metadata (`169.254.169.254`) ranges across up to 3 redirect hops (`5s` timeout, `64KB` HTML cap), parses `<title>` / `og:title`, filters bot-challenge interstitials (`"Just a moment..."`), and logs failures cleanly in `enrichment_errors`.

### 4. Deterministic Triage, Human Review & LLM Error Recovery
| Status | Deterministic Backend Rule |
| --- | --- |
| **REJECTED** | `intent` is `SPAM`, gibberish/irrelevant, or no actionable business request. |
| **AUTO_QUALIFIED** | `intent` is `SALES` or `PARTNERSHIP`, `confidence_score >= 0.75`, contact info present, and verified non-free business email (`MX`) or live company website. |
| **NEEDS_REVIEW** | Low confidence, missing contact info, free email domains, `SUPPORT` inquiries, failed enrichment, or LLM API fallback. |

- **Human Review Drawer:** Inspect raw input, edit extracted fields, and click **Save & Approve** (updates to `APPROVED` and fires the outbound webhook) or **Reject Lead**.
- **Sort Needs Review Modal + Conditional Rerun:** When filtering by **Needs Review**, click **Sort Needs Review** to separate **Needs Human Review** from **LLM API Error** leads. Inside the **LLM API Error** view, individual **Rerun** and paced **Rerun All** buttons reprocess failed leads in-place (`POST /api/leads/[id]/rerun`).

### 5. Outbound Webhooks, Audit Trace & Export
- **Configurable Destination:** Set any `webhook.site`, Discord, or Slack URL in Settings (SSRF-validated). Auto-fires on `AUTO_QUALIFIED` and manual `APPROVED`, supports per-row **Send / Retry Webhook**, and shows a **Pending Webhooks → Send Accepted** bulk action whenever accepted leads are undelivered.
- **Execution Trace & CSV Export:** Every lead stores a timestamped step-by-step audit log (`ingest_received`, `llm_extraction`, `live_enrichment`, `deterministic_triage`, `outbound_webhook`, dedup hits, and reruns). Export the active filtered view to CSV in one click.

---

## API Reference

| Endpoint | Method | Purpose |
| --- | :---: | --- |
| `/api/ingest` | `POST` | Ingest, deduplicate, extract, enrich, triage, persist, and optionally dispatch webhook. |
| `/api/leads` | `GET` | List leads with optional `?status=` & `?search=`, status KPI counts, and pending webhook counts. |
| `/api/leads/[id]` | `GET` / `PATCH` | Fetch full lead trace or edit fields and `APPROVE` / `REJECT` during human review. |
| `/api/leads/[id]/rerun` | `POST` | Re-run extraction, enrichment, and triage in-place on an existing lead (no duplicates). |
| `/api/leads/[id]/retry-webhook` | `POST` | Manually send or retry the outbound webhook for a lead. |
| `/api/settings` | `GET` / `PUT` | Read or save the SSRF-validated outbound webhook URL. |

---

## Testing the Live Webhook (`POST /api/ingest`)

### 1. Valid High-Intent B2B Lead (`201 Created` → `AUTO_QUALIFIED`)

```bash
curl -X POST https://leadflow-ayushkrpal.vercel.app/api/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "source": "email",
    "raw_text": "Hey team, I am Rohan from Linear (rohan@linear.app). Looking to automate our invoice processing ASAP. Budget around $8k, need something live next month."
  }'
```

### 2. Validation Guard (`400 Bad Request`)

```bash
curl -i -X POST https://leadflow-ayushkrpal.vercel.app/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"source": "email", "raw_text": "   "}'
```

---

## Live Stress-Test Summary (100 Concurrent Unique Requests)

Tested live against `https://leadflow-ayushkrpal.vercel.app/api/ingest` (`10` concurrent workers, `100` unique payloads):

| Metric | Observed Live Result |
| --- | --- |
| **HTTP `201 Created` Success Rate** | **100 / 100** (`0` HTTP 500s, `0` crashes, `0` dropped leads) |
| **Full LLM Extractions** | **55 / 100** (`44` `AUTO_QUALIFIED` + `11` Gmail `NEEDS_REVIEW`) |
| **Graceful `HTTP 429` Fallbacks** | **45 / 100** persisted safely to `NEEDS_REVIEW` with trace error logged |
| **In-Place Recovery (`Rerun All`)** | Verified live recovering rate-limited leads into `AUTO_QUALIFIED` without duplicates |

---

## Local Development Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:**
   Create a `.env.local` file in the project root (never commit it):
   - `SUPABASE_URL` — Your Supabase project URL
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (server-side only)
   - `GEMINI_API_KEY` — Google AI Studio free-tier API key
   - `GROQ_API_KEY` *(optional)* — Free-tier Groq failover key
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
3. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` (plus optional `GROQ_API_KEY`) under **Project Settings → Environment Variables**.
4. Deploy — both the dashboard and `POST /api/ingest` go live immediately with open access.

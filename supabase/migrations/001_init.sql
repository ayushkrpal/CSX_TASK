-- Initial schema for Messy Lead Intake & Triage Pipeline
-- Uses timestamptz, CHECK constraints, targeted indexes, and RLS enabled
-- (backend accesses via SUPABASE_SERVICE_ROLE_KEY).

CREATE TABLE IF NOT EXISTS public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL DEFAULT 'unknown',
  external_id text,
  raw_text text NOT NULL,
  content_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('AUTO_QUALIFIED', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED')),
  routing_reason text NOT NULL,
  extracted jsonb NOT NULL DEFAULT '{}'::jsonb,
  enrichment jsonb NOT NULL DEFAULT '{}'::jsonb,
  trace jsonb NOT NULL DEFAULT '[]'::jsonb,
  webhook_status text NOT NULL DEFAULT 'NOT_SENT' CHECK (webhook_status IN ('NOT_SENT', 'DELIVERED', 'FAILED')),
  webhook_last_response jsonb,
  is_duplicate boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_leads_created_at ON public.leads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_status_created_at ON public.leads (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_content_hash ON public.leads (content_hash);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id text PRIMARY KEY,
  outbound_webhook_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id, outbound_webhook_url)
VALUES ('default', NULL)
ON CONFLICT (id) DO NOTHING;

-- Enable Row Level Security (no permissive anon policies; server uses service_role)
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE public.leads TO service_role;
GRANT ALL ON TABLE public.app_settings TO service_role;

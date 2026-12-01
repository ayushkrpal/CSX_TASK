import { z } from "zod";

export const LeadIntentEnum = z.enum([
  "SALES",
  "PARTNERSHIP",
  "SUPPORT",
  "SPAM",
  "UNKNOWN",
]);

export const LeadUrgencyEnum = z.enum(["HIGH", "MEDIUM", "LOW"]);

export const LeadStatusEnum = z.enum([
  "AUTO_QUALIFIED",
  "NEEDS_REVIEW",
  "APPROVED",
  "REJECTED",
]);

export const WebhookStatusEnum = z.enum(["NOT_SENT", "DELIVERED", "FAILED"]);

export const ExtractedLeadSchema = z.object({
  contact_name: z.string().trim().min(1).nullable(),
  email: z.string().trim().min(1).nullable(),
  company_name: z.string().trim().min(1).nullable(),
  company_domain: z.string().trim().min(1).nullable(),
  intent: LeadIntentEnum,
  urgency: LeadUrgencyEnum,
  budget: z.string().trim().min(1).nullable(),
  summary: z.string().trim().min(1),
  confidence_score: z.number().min(0).max(1),
  missing_fields: z.array(z.string()),
});

export type ExtractedLead = z.infer<typeof ExtractedLeadSchema>;

export const EnrichmentResultSchema = z.object({
  domain_valid: z.boolean(),
  is_free_email: z.boolean(),
  website_live: z.boolean(),
  website_status_code: z.number().int().nullable(),
  website_title: z.string().nullable(),
  enrichment_errors: z.array(z.string()),
});

export type EnrichmentResult = z.infer<typeof EnrichmentResultSchema>;

export const TraceEntrySchema = z.object({
  step: z.string(),
  status: z.enum(["ok", "warn", "error", "skipped"]),
  timestamp: z.string(),
  duration_ms: z.number().optional(),
  message: z.string(),
  details: z.record(z.unknown()).optional(),
});

export type TraceEntry = z.infer<typeof TraceEntrySchema>;

export const WebhookDeliveryLogSchema = z.object({
  url: z.string(),
  status_code: z.number().int().nullable(),
  response_body: z.string().nullable(),
  attempted_at: z.string(),
  error: z.string().nullable(),
});

export type WebhookDeliveryLog = z.infer<typeof WebhookDeliveryLogSchema>;

export const IngestRequestSchema = z.object({
  source: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .default("api"),
  raw_text: z
    .string({
      required_error: "raw_text is required and must be a non-empty string.",
      invalid_type_error: "raw_text must be a string.",
    })
    .refine((v) => v.trim().length > 0, {
      message: "raw_text cannot be empty or whitespace only.",
    })
    .refine((v) => v.length <= 15000, {
      message: "raw_text exceeds maximum length of 15,000 characters.",
    }),
  external_id: z.string().trim().max(128).optional().nullable(),
});

export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export const PatchLeadSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED", "NEEDS_REVIEW"]).optional(),
  extracted: ExtractedLeadSchema.partial().optional(),
  routing_reason: z.string().trim().min(1).max(500).optional(),
});

export type PatchLeadInput = z.infer<typeof PatchLeadSchema>;

export interface LeadRecord {
  id: string;
  created_at: string;
  updated_at: string;
  source: string;
  external_id: string | null;
  raw_text: string;
  content_hash: string;
  status: z.infer<typeof LeadStatusEnum>;
  routing_reason: string;
  extracted: ExtractedLead;
  enrichment: EnrichmentResult;
  trace: TraceEntry[];
  webhook_status: z.infer<typeof WebhookStatusEnum>;
  webhook_last_response: WebhookDeliveryLog | null;
  is_duplicate: boolean;
}

export const SettingsUpdateSchema = z.object({
  outbound_webhook_url: z.string().trim().nullable(),
});

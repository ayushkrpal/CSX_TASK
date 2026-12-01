"use client";

import { useState, useEffect } from "react";
import {
  X,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Globe,
  Mail,
  Webhook,
  RefreshCw,
  Clock,
  Loader2,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import type { ExtractedLead, LeadRecord } from "@/lib/schemas";

interface LeadDetailDrawerProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onLeadUpdated: (updated: LeadRecord) => void;
}

export function LeadDetailDrawer({
  lead,
  onClose,
  onLeadUpdated,
}: LeadDetailDrawerProps) {
  const [form, setForm] = useState<ExtractedLead | null>(null);
  const [savingAction, setSavingAction] = useState<
    "approve" | "reject" | "retry" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (lead) {
      setForm({ ...lead.extracted });
      setActionError(null);
    } else {
      setForm(null);
    }
  }, [lead]);

  if (!lead || !form) return null;

  const isReviewable = lead.status === "NEEDS_REVIEW";

  async function handleReviewDecision(decision: "APPROVED" | "REJECTED") {
    if (!lead || !form) return;
    setSavingAction(decision === "APPROVED" ? "approve" : "reject");
    setActionError(null);

    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: decision,
          extracted: {
            contact_name: form.contact_name?.trim() || null,
            email: form.email?.trim() || null,
            company_name: form.company_name?.trim() || null,
            company_domain: form.company_domain?.trim() || null,
            intent: form.intent,
            urgency: form.urgency,
            budget: form.budget?.trim() || null,
            summary: form.summary?.trim() || lead.extracted.summary,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || "Failed to update lead.");
        return;
      }
      onLeadUpdated(data.lead);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSavingAction(null);
    }
  }

  async function handleRetryWebhook() {
    if (!lead) return;
    setSavingAction("retry");
    setActionError(null);

    try {
      const res = await fetch(`/api/leads/${lead.id}/retry-webhook`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || "Failed to retry webhook.");
        return;
      }
      onLeadUpdated(data.lead);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSavingAction(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={lead.status} />
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium uppercase text-slate-600">
                {lead.source}
              </span>
              {lead.external_id && (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                  {lead.external_id}
                </span>
              )}
              {lead.is_duplicate && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                  Duplicate Hit
                </span>
              )}
            </div>
            <h2 className="mt-1.5 text-lg font-semibold text-slate-900">
              {lead.extracted.contact_name ||
                lead.extracted.company_name ||
                "Unnamed Lead"}
            </h2>
            <p className="font-mono text-xs text-slate-400">
              ID: {lead.id} • {new Date(lead.created_at).toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {actionError && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Routing Reason */}
          <section className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
              Deterministic Routing Reason
            </h3>
            <p className="mt-1 text-sm text-indigo-950">{lead.routing_reason}</p>
          </section>

          {/* Raw Input */}
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Original Raw Input
            </h3>
            <pre className="mt-1.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-sm text-slate-800">
              {lead.raw_text}
            </pre>
          </section>

          {/* Extracted Fields (Editable when NEEDS_REVIEW) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Structured Extraction{" "}
                {isReviewable && (
                  <span className="ml-1 font-normal normal-case text-indigo-600">
                    (Editable for human review)
                  </span>
                )}
              </h3>
              <span className="text-xs font-medium text-slate-600">
                Confidence:{" "}
                <strong>
                  {Math.round((lead.extracted.confidence_score || 0) * 100)}%
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldInput
                label="Contact Name"
                value={form.contact_name || ""}
                disabled={!isReviewable}
                onChange={(v) => setForm({ ...form, contact_name: v || null })}
              />
              <FieldInput
                label="Email"
                value={form.email || ""}
                disabled={!isReviewable}
                onChange={(v) => setForm({ ...form, email: v || null })}
              />
              <FieldInput
                label="Company Name"
                value={form.company_name || ""}
                disabled={!isReviewable}
                onChange={(v) => setForm({ ...form, company_name: v || null })}
              />
              <FieldInput
                label="Company Domain"
                value={form.company_domain || ""}
                disabled={!isReviewable}
                onChange={(v) => setForm({ ...form, company_domain: v || null })}
              />
              <div>
                <label className="block text-[11px] font-medium text-slate-500">
                  Intent
                </label>
                <select
                  disabled={!isReviewable}
                  value={form.intent}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      intent: e.target.value as ExtractedLead["intent"],
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
                >
                  <option value="SALES">SALES</option>
                  <option value="PARTNERSHIP">PARTNERSHIP</option>
                  <option value="SUPPORT">SUPPORT</option>
                  <option value="SPAM">SPAM</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500">
                  Urgency
                </label>
                <select
                  disabled={!isReviewable}
                  value={form.urgency}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      urgency: e.target.value as ExtractedLead["urgency"],
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
                >
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </div>
              <FieldInput
                label="Budget"
                value={form.budget || ""}
                disabled={!isReviewable}
                onChange={(v) => setForm({ ...form, budget: v || null })}
              />
              <div>
                <label className="block text-[11px] font-medium text-slate-500">
                  Missing Fields
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {lead.extracted.missing_fields?.length > 0 ? (
                    lead.extracted.missing_fields.map((f) => (
                      <span
                        key={f}
                        className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 border border-amber-200"
                      >
                        {f}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-emerald-700">None</span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500">
                Summary
              </label>
              <textarea
                rows={2}
                disabled={!isReviewable}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            {isReviewable && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={savingAction !== null}
                  onClick={() => handleReviewDecision("APPROVED")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingAction === "approve" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Save &amp; Approve (Send Webhook)
                </button>
                <button
                  type="button"
                  disabled={savingAction !== null}
                  onClick={() => handleReviewDecision("REJECTED")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                >
                  {savingAction === "reject" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  Reject Lead
                </button>
              </div>
            )}
          </section>

          {/* Live Enrichment */}
          <section className="space-y-2.5 rounded-lg border border-slate-200 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Live External Enrichment
            </h3>
            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-slate-400" />
                <span className="text-slate-600">DNS / MX Valid:</span>
                <span
                  className={`font-semibold ${
                    lead.enrichment.domain_valid
                      ? "text-emerald-700"
                      : "text-rose-600"
                  }`}
                >
                  {lead.enrichment.domain_valid ? "Yes" : "No"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {lead.enrichment.is_free_email ? (
                  <ShieldAlert className="h-4 w-4 text-amber-500" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                )}
                <span className="text-slate-600">Free Email Provider:</span>
                <span className="font-semibold text-slate-800">
                  {lead.enrichment.is_free_email ? "Yes (Personal)" : "No"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-slate-400" />
                <span className="text-slate-600">Website Live:</span>
                <span
                  className={`font-semibold ${
                    lead.enrichment.website_live
                      ? "text-emerald-700"
                      : "text-slate-600"
                  }`}
                >
                  {lead.enrichment.website_live
                    ? `Yes (HTTP ${lead.enrichment.website_status_code})`
                    : lead.enrichment.website_status_code
                    ? `No (HTTP ${lead.enrichment.website_status_code})`
                    : "Unreachable / N/A"}
                </span>
              </div>
              <div className="truncate">
                <span className="text-slate-600">Page Title: </span>
                <span className="font-medium text-slate-800">
                  {lead.enrichment.website_title || "—"}
                </span>
              </div>
            </div>

            {lead.enrichment.enrichment_errors?.length > 0 && (
              <div className="mt-2 rounded bg-amber-50 p-2.5 text-xs text-amber-900">
                <div className="font-semibold">Enrichment Notes / Errors:</div>
                <ul className="mt-1 list-disc pl-4 space-y-0.5">
                  {lead.enrichment.enrichment_errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Outbound Webhook */}
          <section className="space-y-2.5 rounded-lg border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Webhook className="h-3.5 w-3.5" />
                Outbound Webhook Delivery
              </h3>
              <button
                type="button"
                disabled={savingAction !== null}
                onClick={handleRetryWebhook}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3 w-3 ${
                    savingAction === "retry" ? "animate-spin" : ""
                  }`}
                />
                Retry Webhook
              </button>
            </div>

            <div className="text-xs text-slate-700 space-y-1">
              <div>
                Status:{" "}
                <span
                  className={`inline-block rounded px-1.5 py-0.5 font-semibold ${
                    lead.webhook_status === "DELIVERED"
                      ? "bg-emerald-100 text-emerald-800"
                      : lead.webhook_status === "FAILED"
                      ? "bg-rose-100 text-rose-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {lead.webhook_status}
                </span>
              </div>
              {lead.webhook_last_response && (
                <div className="rounded bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700 space-y-1">
                  <div>URL: {lead.webhook_last_response.url}</div>
                  <div>
                    HTTP Status:{" "}
                    {lead.webhook_last_response.status_code ?? "N/A"}
                  </div>
                  <div>
                    Attempted:{" "}
                    {new Date(
                      lead.webhook_last_response.attempted_at
                    ).toLocaleString()}
                  </div>
                  {lead.webhook_last_response.error && (
                    <div className="text-rose-600">
                      Error: {lead.webhook_last_response.error}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Execution Trace (Audit Log) */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Clock className="h-3.5 w-3.5" />
              Execution Trace (Audit Log)
            </h3>
            <div className="space-y-2">
              {(lead.trace || []).map((entry, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          entry.status === "ok"
                            ? "bg-emerald-500"
                            : entry.status === "warn"
                            ? "bg-amber-500"
                            : entry.status === "error"
                            ? "bg-rose-500"
                            : "bg-slate-400"
                        }`}
                      />
                      <span className="font-mono font-semibold text-slate-800">
                        {entry.step}
                      </span>
                      {typeof entry.duration_ms === "number" && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 border border-slate-200">
                          {entry.duration_ms}ms
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-slate-400">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{entry.message}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function FieldInput({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      <label className="block text-[11px] font-medium text-slate-500">
        {label}
      </label>
      <input
        type="text"
        value={value}
        disabled={disabled}
        placeholder="null"
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-800 placeholder-slate-300 disabled:bg-slate-50 disabled:text-slate-600"
      />
    </div>
  );
}

export function StatusPill({ status }: { status: LeadRecord["status"] }) {
  const styles: Record<LeadRecord["status"], string> = {
    AUTO_QUALIFIED: "bg-emerald-100 text-emerald-800 border-emerald-200",
    APPROVED: "bg-teal-100 text-teal-800 border-teal-200",
    NEEDS_REVIEW: "bg-amber-100 text-amber-800 border-amber-200",
    REJECTED: "bg-rose-100 text-rose-800 border-rose-200",
  };
  const labels: Record<LeadRecord["status"], string> = {
    AUTO_QUALIFIED: "Auto-Qualified",
    APPROVED: "Approved",
    NEEDS_REVIEW: "Needs Review",
    REJECTED: "Rejected",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

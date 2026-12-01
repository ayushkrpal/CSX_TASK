"use client";

import { useState, useEffect, useRef } from "react";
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
  Send,
} from "lucide-react";
import type { ExtractedLead, LeadRecord } from "@/lib/schemas";

export type DrawerSection = "top" | "status" | "enrichment" | "trace";

interface LeadDetailDrawerProps {
  lead: LeadRecord | null;
  focusSection?: DrawerSection;
  focusNonce?: number;
  onClose: () => void;
  onLeadUpdated: (updated: LeadRecord) => void;
}

export function LeadDetailDrawer({
  lead,
  focusSection = "top",
  focusNonce = 0,
  onClose,
  onLeadUpdated,
}: LeadDetailDrawerProps) {
  const [form, setForm] = useState<ExtractedLead | null>(null);
  const [savingAction, setSavingAction] = useState<
    "approve" | "reject" | "retry" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<DrawerSection | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLElement>(null);
  const enrichmentRef = useRef<HTMLElement>(null);
  const traceRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (lead) {
      setForm({ ...lead.extracted });
      setActionError(null);
    } else {
      setForm(null);
    }
  }, [lead]);

  useEffect(() => {
    if (!lead) return;
    const timer = setTimeout(() => {
      if (focusSection === "top") {
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      } else if (focusSection === "enrichment") {
        enrichmentRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      } else if (focusSection === "status") {
        statusRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      } else if (focusSection === "trace") {
        traceRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }
      if (focusSection !== "top") {
        setHighlighted(focusSection);
      } else {
        setHighlighted(null);
      }
    }, 60);

    const clearHighlight = setTimeout(() => setHighlighted(null), 1600);
    return () => {
      clearTimeout(timer);
      clearTimeout(clearHighlight);
    };
  }, [lead, focusSection, focusNonce]);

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
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200/80 bg-slate-50/60 px-6 py-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={lead.status} />
              <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600 ring-1 ring-slate-200">
                {lead.source}
              </span>
              {lead.external_id && (
                <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
                  {lead.external_id}
                </span>
              )}
              {lead.is_duplicate && (
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  Duplicate
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">
              {lead.extracted.contact_name ||
                lead.extracted.company_name ||
                "Unnamed Lead"}
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
              {lead.id} • {new Date(lead.created_at).toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-200/60 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div
          ref={scrollContainerRef}
          className="flex-1 space-y-6 overflow-y-auto scroll-smooth px-6 py-5"
        >
          {actionError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Routing Reason */}
          <section className="rounded-xl border border-indigo-200/70 bg-indigo-50/60 p-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
              Deterministic Routing Decision
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-indigo-950">
              {lead.routing_reason}
            </p>
          </section>

          {/* Raw Input */}
          <section>
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Original Raw Input
            </h3>
            <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 font-sans text-sm leading-relaxed text-slate-800">
              {lead.raw_text}
            </pre>
          </section>

          {/* Extracted Fields & Human Review Actions */}
          <section
            ref={statusRef}
            className={`space-y-3 rounded-xl border p-4 transition-all ${
              highlighted === "status"
                ? "border-indigo-400 ring-2 ring-indigo-500/20 bg-indigo-50/20"
                : "border-slate-200/80"
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Structured Extraction{" "}
                {isReviewable && (
                  <span className="ml-1 font-semibold normal-case text-indigo-600">
                    (Editable for review)
                  </span>
                )}
              </h3>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                Confidence: {Math.round((lead.extracted.confidence_score || 0) * 100)}%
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
                <label className="block text-[11px] font-semibold text-slate-500">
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
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
                >
                  <option value="SALES">SALES</option>
                  <option value="PARTNERSHIP">PARTNERSHIP</option>
                  <option value="SUPPORT">SUPPORT</option>
                  <option value="SPAM">SPAM</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500">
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
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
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
                <label className="block text-[11px] font-semibold text-slate-500">
                  Missing Fields
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {lead.extracted.missing_fields?.length > 0 ? (
                    lead.extracted.missing_fields.map((f) => (
                      <span
                        key={f}
                        className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800"
                      >
                        {f}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs font-medium text-emerald-700">
                      None
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500">
                Summary
              </label>
              <textarea
                rows={2}
                disabled={!isReviewable}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
              />
            </div>

            {isReviewable && (
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={savingAction !== null}
                  onClick={() => handleReviewDecision("APPROVED")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 disabled:opacity-60"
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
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
          <section
            ref={enrichmentRef}
            className={`space-y-3 rounded-xl border p-4 transition-all ${
              highlighted === "enrichment"
                ? "border-indigo-400 ring-2 ring-indigo-500/20 bg-indigo-50/20"
                : "border-slate-200/80"
            }`}
          >
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Live External Enrichment
            </h3>
            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
              <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <Mail className="h-4 w-4 text-slate-400" />
                <span className="text-slate-500">DNS / MX:</span>
                <span
                  className={`font-semibold ${
                    lead.enrichment.domain_valid
                      ? "text-emerald-700"
                      : "text-rose-600"
                  }`}
                >
                  {lead.enrichment.domain_valid ? "Valid" : "Invalid / None"}
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                {lead.enrichment.is_free_email ? (
                  <ShieldAlert className="h-4 w-4 text-amber-500" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                )}
                <span className="text-slate-500">Email Type:</span>
                <span className="font-semibold text-slate-800">
                  {lead.enrichment.is_free_email ? "Free / Personal" : "Business"}
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <Globe className="h-4 w-4 text-slate-400" />
                <span className="text-slate-500">Website:</span>
                <span
                  className={`font-semibold ${
                    lead.enrichment.website_live
                      ? "text-emerald-700"
                      : "text-slate-600"
                  }`}
                >
                  {lead.enrichment.website_live
                    ? `Live (HTTP ${lead.enrichment.website_status_code})`
                    : lead.enrichment.website_status_code
                    ? `HTTP ${lead.enrichment.website_status_code}`
                    : "Unreachable"}
                </span>
              </div>
              <div className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2.5">
                <span className="text-slate-500">Website Title: </span>
                <span className="break-words font-semibold text-slate-800">
                  {lead.enrichment.website_title ||
                    (lead.enrichment.website_live
                      ? "Not exposed by website (protected or dynamic page)"
                      : "Not available (website unreachable)")}
                </span>
              </div>
            </div>

            {lead.enrichment.enrichment_errors?.length > 0 && (
              <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-900">
                <div className="font-semibold">Enrichment Notes / Errors:</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {lead.enrichment.enrichment_errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Outbound Webhook */}
          <section className="space-y-3 rounded-xl border border-slate-200/80 p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Webhook className="h-3.5 w-3.5" />
                Outbound Webhook Delivery
              </h3>
              <button
                type="button"
                disabled={savingAction !== null}
                onClick={handleRetryWebhook}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {savingAction === "retry" ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : lead.webhook_status === "NOT_SENT" ? (
                  <Send className="h-3 w-3" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                {lead.webhook_status === "NOT_SENT"
                  ? "Send Webhook Now"
                  : "Retry Webhook"}
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-700">
              <div>
                Status:{" "}
                <span
                  className={`inline-block rounded-md px-2 py-0.5 font-semibold ${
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
                <div className="space-y-1 rounded-lg bg-slate-50 p-3 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200/70">
                  <div className="truncate">
                    URL: {lead.webhook_last_response.url}
                  </div>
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

          {/* Execution Trace Timeline */}
          <section
            ref={traceRef}
            className={`space-y-3 rounded-xl p-1 transition-all ${
              highlighted === "trace"
                ? "ring-2 ring-indigo-500/25 bg-indigo-50/20 p-3"
                : ""
            }`}
          >
            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Clock className="h-3.5 w-3.5" />
              Execution Trace (Audit Log)
            </h3>
            <div className="relative space-y-2.5 pl-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-slate-200">
              {(lead.trace || []).map((entry, idx) => (
                <div
                  key={idx}
                  className="relative rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs"
                >
                  <span
                    className={`absolute -left-[15px] top-4 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                      entry.status === "ok"
                        ? "bg-emerald-500"
                        : entry.status === "warn"
                        ? "bg-amber-500"
                        : entry.status === "error"
                        ? "bg-rose-500"
                        : "bg-slate-400"
                    }`}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-800">
                        {entry.step}
                      </span>
                      {typeof entry.duration_ms === "number" && (
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 ring-1 ring-slate-200">
                          {entry.duration_ms}ms
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-slate-400">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-600">
                    {entry.message}
                  </p>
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
      <label className="block text-[11px] font-semibold text-slate-500">
        {label}
      </label>
      <input
        type="text"
        value={value}
        disabled={disabled}
        placeholder="null"
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 placeholder-slate-300 disabled:bg-slate-50 disabled:text-slate-600"
      />
    </div>
  );
}

export function StatusPill({ status }: { status: LeadRecord["status"] }) {
  const styles: Record<LeadRecord["status"], { pill: string; dot: string; label: string }> = {
    AUTO_QUALIFIED: {
      pill: "bg-emerald-50 text-emerald-700 border-emerald-200/90",
      dot: "bg-emerald-500",
      label: "Auto-Qualified",
    },
    APPROVED: {
      pill: "bg-teal-50 text-teal-700 border-teal-200/90",
      dot: "bg-teal-500",
      label: "Approved",
    },
    NEEDS_REVIEW: {
      pill: "bg-amber-50/90 text-amber-800 border-amber-200/90",
      dot: "bg-amber-500",
      label: "Needs Review",
    },
    REJECTED: {
      pill: "bg-rose-50 text-rose-700 border-rose-200/90",
      dot: "bg-rose-500",
      label: "Rejected",
    },
  };
  const cfg = styles[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold leading-none ${cfg.pill}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

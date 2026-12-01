"use client";

import { useState, useEffect, useCallback } from "react";
import {
  X,
  AlertTriangle,
  Clock,
  ChevronRight,
  SlidersHorizontal,
  Loader2,
  Layers,
  RotateCcw,
} from "lucide-react";
import type { LeadRecord } from "@/lib/schemas";

export type ReviewSubFilter = "all" | "human_review" | "llm_error";

export function isLlmApiErrorLead(lead: LeadRecord): boolean {
  if (lead.status !== "NEEDS_REVIEW") return false;
  if (
    lead.routing_reason.toLowerCase().includes("llm extraction failed") ||
    (lead.extracted?.summary || "").startsWith(
      "Automatic extraction unavailable"
    )
  ) {
    return true;
  }
  if (Array.isArray(lead.trace)) {
    const extractionSteps = lead.trace.filter(
      (t) => t.step === "llm_extraction"
    );
    const latest = extractionSteps[extractionSteps.length - 1];
    if (
      latest &&
      (latest.status === "error" ||
        /429|quota|rate limit/i.test(latest.message || ""))
    ) {
      return true;
    }
  }
  return false;
}

interface NeedsReviewModalProps {
  open: boolean;
  initialFilter: ReviewSubFilter;
  onClose: () => void;
  onApplyFilter: (filter: ReviewSubFilter) => void;
  onInspectLead: (lead: LeadRecord) => void;
  onLeadsChanged: () => void;
}

export function NeedsReviewModal({
  open,
  initialFilter,
  onClose,
  onApplyFilter,
  onInspectLead,
  onLeadsChanged,
}: NeedsReviewModalProps) {
  const [selectedTab, setSelectedTab] =
    useState<ReviewSubFilter>(initialFilter);
  const [reviewLeads, setReviewLeads] = useState<LeadRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [rerunningIds, setRerunningIds] = useState<Record<string, boolean>>({});
  const [rerunningAll, setRerunningAll] = useState(false);
  const [rerunAllProgress, setRerunAllProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadReviewLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/leads?status=NEEDS_REVIEW", {
        cache: "no-store",
      });
      const data = await res.json();
      setReviewLeads(Array.isArray(data.leads) ? data.leads : []);
    } catch {
      setReviewLeads([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelectedTab(initialFilter);
    setStatusMessage(null);
    loadReviewLeads();
  }, [open, initialFilter, loadReviewLeads]);

  if (!open) return null;

  const llmErrorLeads = reviewLeads.filter(isLlmApiErrorLead);
  const humanReviewLeads = reviewLeads.filter((l) => !isLlmApiErrorLead(l));

  const visibleLeads =
    selectedTab === "llm_error"
      ? llmErrorLeads
      : selectedTab === "human_review"
      ? humanReviewLeads
      : reviewLeads;

  async function handleRerunSingle(lead: LeadRecord) {
    if (rerunningIds[lead.id] || rerunningAll) return;
    setRerunningIds((prev) => ({ ...prev, [lead.id]: true }));
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}/rerun`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data.lead) {
        const updated = data.lead as LeadRecord;
        setReviewLeads((prev) =>
          updated.status === "NEEDS_REVIEW"
            ? prev.map((item) => (item.id === updated.id ? updated : item))
            : prev.filter((item) => item.id !== updated.id)
        );
        setStatusMessage(
          data.extraction_failed
            ? "Rerun still hit an LLM API error — try again shortly."
            : `Lead reprocessed cleanly (${updated.status}).`
        );
        onLeadsChanged();
      } else {
        setStatusMessage(data.error || "Rerun failed.");
      }
    } catch {
      setStatusMessage("Network error while rerunning lead.");
    } finally {
      setRerunningIds((prev) => {
        const next = { ...prev };
        delete next[lead.id];
        return next;
      });
    }
  }

  async function handleRerunAll() {
    if (rerunningAll || llmErrorLeads.length === 0) return;
    const targets = [...llmErrorLeads];
    setRerunningAll(true);
    setStatusMessage(null);
    setRerunAllProgress({ done: 0, total: targets.length });

    let recovered = 0;
    let stillFailed = 0;

    for (let i = 0; i < targets.length; i++) {
      const lead = targets[i];
      try {
        const res = await fetch(`/api/leads/${lead.id}/rerun`, {
          method: "POST",
        });
        const data = await res.json();
        if (res.ok && data.lead && !data.extraction_failed) {
          recovered++;
        } else {
          stillFailed++;
        }
      } catch {
        stillFailed++;
      }

      setRerunAllProgress({ done: i + 1, total: targets.length });

      if (i < targets.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    await loadReviewLeads();
    onLeadsChanged();
    setRerunningAll(false);
    setRerunAllProgress(null);
    setStatusMessage(
      stillFailed === 0
        ? `Reran all ${recovered} leads successfully.`
        : `Recovered ${recovered} of ${targets.length} leads (${stillFailed} still hit an LLM API error).`
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Sort Needs Review Leads
              </h2>
              <p className="text-xs text-slate-500">
                Separate actual review leads from LLM API errors.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Selector Cards */}
        <div className="grid grid-cols-1 gap-2.5 border-b border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => setSelectedTab("all")}
            className={`rounded-xl border p-3 text-left transition ${
              selectedTab === "all"
                ? "border-slate-900 bg-white ring-2 ring-slate-900/10"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">
                All Needs Review
              </span>
              <Layers className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
              {reviewLeads.length}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedTab("human_review")}
            className={`rounded-xl border p-3 text-left transition ${
              selectedTab === "human_review"
                ? "border-amber-500 bg-amber-50/50 ring-2 ring-amber-500/20"
                : "border-slate-200 bg-white hover:border-amber-300"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-800">
                Needs Human Review
              </span>
              <Clock className="h-3.5 w-3.5 text-amber-600" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-amber-700 tabular-nums">
              {humanReviewLeads.length}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedTab("llm_error")}
            className={`rounded-xl border p-3 text-left transition ${
              selectedTab === "llm_error"
                ? "border-rose-500 bg-rose-50/50 ring-2 ring-rose-500/20"
                : "border-slate-200 bg-white hover:border-rose-300"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-800">
                LLM API Error
              </span>
              <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-rose-700 tabular-nums">
              {llmErrorLeads.length}
            </div>
          </button>
        </div>

        {statusMessage && (
          <div className="border-b border-indigo-100 bg-indigo-50/70 px-5 py-2 text-xs font-medium text-indigo-800">
            {statusMessage}
          </div>
        )}

        {/* Separated Leads Preview List */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-500" />
              Loading Needs Review leads...
            </div>
          ) : visibleLeads.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No leads in this category.
            </div>
          ) : (
            <div className="space-y-2">
              {visibleLeads.map((lead) => {
                const isError = isLlmApiErrorLead(lead);
                const isRerunning = Boolean(rerunningIds[lead.id]);
                return (
                  <div
                    key={lead.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 transition hover:border-indigo-200 hover:bg-indigo-50/20"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {lead.extracted?.contact_name ||
                            lead.extracted?.email ||
                            lead.extracted?.company_name ||
                            "Unknown Sender"}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                            isError
                              ? "bg-rose-50 text-rose-700 ring-rose-600/20"
                              : "bg-amber-50 text-amber-800 ring-amber-600/20"
                          }`}
                        >
                          {isError ? "LLM API Error" : "Needs Human Review"}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {isError
                          ? lead.raw_text
                          : lead.routing_reason || lead.extracted?.summary}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {/* Individual Rerun button appears ONLY in LLM API Error view */}
                      {selectedTab === "llm_error" && (
                        <button
                          type="button"
                          disabled={isRerunning || rerunningAll}
                          onClick={() => handleRerunSingle(lead)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-600 hover:text-white disabled:opacity-50"
                        >
                          {isRerunning ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          {isRerunning ? "Rerunning..." : "Rerun"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onInspectLead(lead);
                        }}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
                      >
                        Inspect
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
          <span className="text-xs text-slate-500">
            Showing {visibleLeads.length} of {reviewLeads.length} leads
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {/* Rerun All button appears ONLY in LLM API Error view */}
            {selectedTab === "llm_error" && llmErrorLeads.length > 0 && (
              <button
                type="button"
                disabled={rerunningAll}
                onClick={handleRerunAll}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-rose-700 disabled:opacity-60"
              >
                {rerunningAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {rerunningAll && rerunAllProgress
                  ? `Rerunning ${rerunAllProgress.done}/${rerunAllProgress.total}...`
                  : `Rerun All (${llmErrorLeads.length})`}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyFilter(selectedTab);
                onClose();
              }}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700"
            >
              Show in Main Table
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

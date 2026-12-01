"use client";

import { useState, useEffect } from "react";
import {
  X,
  AlertTriangle,
  Clock,
  ChevronRight,
  SlidersHorizontal,
  Loader2,
  Layers,
} from "lucide-react";
import type { LeadRecord } from "@/lib/schemas";

export type ReviewSubFilter = "all" | "human_review" | "rate_limit";

export function isRateLimitReviewLead(lead: LeadRecord): boolean {
  if (lead.status !== "NEEDS_REVIEW") return false;
  if (
    lead.routing_reason.toLowerCase().includes("llm extraction failed") ||
    (lead.extracted?.summary || "").startsWith(
      "Automatic extraction unavailable"
    )
  ) {
    return true;
  }
  return (
    Array.isArray(lead.trace) &&
    lead.trace.some(
      (t) =>
        t.step === "llm_extraction" &&
        (t.status === "error" || /429|quota|rate limit/i.test(t.message || ""))
    )
  );
}

interface NeedsReviewModalProps {
  open: boolean;
  initialFilter: ReviewSubFilter;
  onClose: () => void;
  onApplyFilter: (filter: ReviewSubFilter) => void;
  onInspectLead: (lead: LeadRecord) => void;
}

export function NeedsReviewModal({
  open,
  initialFilter,
  onClose,
  onApplyFilter,
  onInspectLead,
}: NeedsReviewModalProps) {
  const [selectedTab, setSelectedTab] =
    useState<ReviewSubFilter>(initialFilter);
  const [reviewLeads, setReviewLeads] = useState<LeadRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedTab(initialFilter);

    let cancelled = false;
    setLoading(true);
    fetch("/api/leads?status=NEEDS_REVIEW", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) {
          setReviewLeads(Array.isArray(data.leads) ? data.leads : []);
        }
      })
      .catch(() => {
        if (!cancelled) setReviewLeads([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, initialFilter]);

  if (!open) return null;

  const rateLimitLeads = reviewLeads.filter(isRateLimitReviewLead);
  const humanReviewLeads = reviewLeads.filter((l) => !isRateLimitReviewLead(l));

  const visibleLeads =
    selectedTab === "rate_limit"
      ? rateLimitLeads
      : selectedTab === "human_review"
      ? humanReviewLeads
      : reviewLeads;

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
                Separate actual review leads from Gemini API rate-limit errors.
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
            onClick={() => setSelectedTab("rate_limit")}
            className={`rounded-xl border p-3 text-left transition ${
              selectedTab === "rate_limit"
                ? "border-rose-500 bg-rose-50/50 ring-2 ring-rose-500/20"
                : "border-slate-200 bg-white hover:border-rose-300"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-800">
                Gemini API Limit
              </span>
              <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
            </div>
            <div className="mt-1.5 text-xl font-bold text-rose-700 tabular-nums">
              {rateLimitLeads.length}
            </div>
          </button>
        </div>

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
                const isLimit = isRateLimitReviewLead(lead);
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
                            isLimit
                              ? "bg-rose-50 text-rose-700 ring-rose-600/20"
                              : "bg-amber-50 text-amber-800 ring-amber-600/20"
                          }`}
                        >
                          {isLimit ? "Gemini API Limit" : "Needs Human Review"}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {isLimit
                          ? lead.raw_text
                          : lead.routing_reason || lead.extracted?.summary}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onInspectLead(lead);
                      }}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
                    >
                      Inspect
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
          <span className="text-xs text-slate-500">
            Showing {visibleLeads.length} of {reviewLeads.length} leads
          </span>
          <div className="flex items-center gap-2">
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

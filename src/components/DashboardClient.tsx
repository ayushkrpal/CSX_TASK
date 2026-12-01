"use client";

import { useState, useEffect, useCallback } from "react";
import Papa from "papaparse";
import {
  Settings,
  Download,
  RefreshCw,
  Search,
  Globe,
  Mail,
  Webhook,
  Inbox,
  FileSpreadsheet,
  Terminal,
  ChevronRight,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Clock,
  ShieldCheck,
  XCircle,
  Copy,
  Check,
  Layers,
  SlidersHorizontal,
  X,
  RotateCcw,
} from "lucide-react";
import type { LeadRecord } from "@/lib/schemas";
import { SingleLeadForm } from "./SingleLeadForm";
import { CsvUploader } from "./CsvUploader";
import { SettingsModal } from "./SettingsModal";
import {
  NeedsReviewModal,
  isLlmApiErrorLead,
  type ReviewSubFilter,
} from "./NeedsReviewModal";
import {
  LeadDetailDrawer,
  StatusPill,
  type DrawerSection,
} from "./LeadDetailDrawer";

type FilterStatus =
  | "ALL"
  | "AUTO_QUALIFIED"
  | "NEEDS_REVIEW"
  | "APPROVED"
  | "REJECTED";

interface StatusCounts {
  ALL: number;
  AUTO_QUALIFIED: number;
  NEEDS_REVIEW: number;
  APPROVED: number;
  REJECTED: number;
}

interface ToastState {
  type: "success" | "error" | "info";
  title: string;
  detail?: string;
}

function getInitials(lead: LeadRecord): string {
  const name =
    lead.extracted?.contact_name ||
    lead.extracted?.company_name ||
    lead.extracted?.email ||
    "?";
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function timeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function DashboardClient() {
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [counts, setCounts] = useState<StatusCounts>({
    ALL: 0,
    AUTO_QUALIFIED: 0,
    NEEDS_REVIEW: 0,
    APPROVED: 0,
    REJECTED: 0,
  });
  const [pendingWebhooks, setPendingWebhooks] = useState({
    accepted: 0,
    review: 0,
    rejected: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterStatus>("ALL");
  const [search, setSearch] = useState("");
  const [intakeTab, setIntakeTab] = useState<"single" | "csv" | "api">(
    "single"
  );
  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [drawerSection, setDrawerSection] = useState<DrawerSection>("top");
  const [drawerNonce, setDrawerNonce] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewSubFilter, setReviewSubFilter] =
    useState<ReviewSubFilter>("all");

  function openLeadDrawer(lead: LeadRecord, section: DrawerSection) {
    setSelectedLead(lead);
    setDrawerSection(section);
    setDrawerNonce((n) => n + 1);
  }
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);
  const LIVE_API_ORIGIN = "https://csx-task.vercel.app";
  const [origin, setOrigin] = useState(LIVE_API_ORIGIN);
  const [sendingWebhookIds, setSendingWebhookIds] = useState<Record<string, boolean>>({});
  const [rerunningIds, setRerunningIds] = useState<Record<string, boolean>>({});
  const [rerunningAll, setRerunningAll] = useState(false);
  const [rerunAllProgress, setRerunAllProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [bulkSendingGroup, setBulkSendingGroup] = useState<
    "accepted" | "review" | "rejected" | null
  >(null);
  const [bulkProgress, setBulkProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      !window.location.hostname.includes("localhost") &&
      window.location.hostname !== "127.0.0.1"
    ) {
      setOrigin(window.location.origin);
    }
  }, []);

  const showToast = useCallback((next: ToastState) => {
    setToast(next);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (activeFilter !== "ALL") params.set("status", activeFilter);
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/leads?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load leads");
      }
      setLeads(data.leads || []);
      if (data.counts) setCounts(data.counts);
      if (data.pendingWebhookCounts) setPendingWebhooks(data.pendingWebhookCounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leads");
    } finally {
      setLoading(false);
    }
  }, [activeFilter, search]);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setWebhookUrl(data.outbound_webhook_url ?? null);
      }
    } catch {
      // ignore transient settings load error
    }
  }, []);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  async function handleInstantWebhookSend(
    e: React.MouseEvent,
    lead: LeadRecord
  ) {
    e.stopPropagation();

    if (!webhookUrl) {
      showToast({
        type: "info",
        title: "No outbound webhook URL configured",
        detail: "Paste a Discord, Slack, or webhook.site URL in Settings first.",
      });
      setSettingsOpen(true);
      return;
    }

    if (sendingWebhookIds[lead.id]) return;

    setSendingWebhookIds((prev) => ({ ...prev, [lead.id]: true }));
    try {
      const res = await fetch(`/api/leads/${lead.id}/retry-webhook`, {
        method: "POST",
      });
      const data = await res.json();

      if (!res.ok) {
        showToast({
          type: "error",
          title: "Webhook request failed",
          detail: data.error || `HTTP ${res.status}`,
        });
        return;
      }

      const updated = data.lead as LeadRecord;
      setLeads((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      if (selectedLead?.id === updated.id) {
        setSelectedLead(updated);
      }
      fetchLeads();

      if (updated.webhook_status === "DELIVERED") {
        const code = updated.webhook_last_response?.status_code;
        showToast({
          type: "success",
          title: "Webhook sent successfully",
          detail: `${
            updated.extracted?.contact_name ||
            updated.extracted?.company_name ||
            "Lead"
          } delivered${code ? ` (HTTP ${code})` : ""}.`,
        });
      } else {
        showToast({
          type: "error",
          title: "Webhook delivery failed",
          detail:
            updated.webhook_last_response?.error ||
            "Remote endpoint rejected the payload.",
        });
      }
    } catch (err) {
      showToast({
        type: "error",
        title: "Network error sending webhook",
        detail: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setSendingWebhookIds((prev) => {
        const next = { ...prev };
        delete next[lead.id];
        return next;
      });
    }
  }

  async function handleBulkWebhookSend(
    group: "accepted" | "review" | "rejected"
  ) {
    if (!webhookUrl) {
      showToast({
        type: "info",
        title: "No outbound webhook URL configured",
        detail: "Paste a Discord, Slack, or webhook.site URL in Settings first.",
      });
      setSettingsOpen(true);
      return;
    }

    if (bulkSendingGroup) return;

    const groupLabel =
      group === "accepted"
        ? "accepted"
        : group === "review"
        ? "under review"
        : "rejected";

    setBulkSendingGroup(group);
    setBulkProgress(null);

    try {
      const res = await fetch("/api/leads", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load leads for bulk webhook.");
      }

      const allLeads = (data.leads || []) as LeadRecord[];
      const targets = allLeads.filter((lead) => {
        if (lead.webhook_status === "DELIVERED") return false;
        if (group === "accepted") {
          return lead.status === "AUTO_QUALIFIED" || lead.status === "APPROVED";
        }
        if (group === "review") {
          return lead.status === "NEEDS_REVIEW";
        }
        return lead.status === "REJECTED";
      });

      if (targets.length === 0) {
        showToast({
          type: "info",
          title: `No pending ${groupLabel} webhooks`,
          detail: "All leads in this category have already been delivered.",
        });
        return;
      }

      setBulkProgress({ done: 0, total: targets.length });
      let delivered = 0;
      let failed = 0;

      for (let i = 0; i < targets.length; i++) {
        const lead = targets[i];
        try {
          const sendRes = await fetch(`/api/leads/${lead.id}/retry-webhook`, {
            method: "POST",
          });
          const sendData = await sendRes.json();
          if (sendRes.ok && sendData.lead?.webhook_status === "DELIVERED") {
            delivered++;
          } else {
            failed++;
          }
        } catch {
          failed++;
        }

        setBulkProgress({ done: i + 1, total: targets.length });

        // Pace requests gently to avoid Discord/Slack webhook rate limits
        if (i < targets.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }

      await fetchLeads();

      showToast({
        type: failed === 0 ? "success" : delivered > 0 ? "info" : "error",
        title:
          failed === 0
            ? `Sent all ${delivered} ${groupLabel} leads`
            : `Sent ${delivered} of ${targets.length} ${groupLabel} leads`,
        detail:
          failed > 0
            ? `${failed} delivery attempt${failed === 1 ? "" : "s"} failed — check the Inspector trace for details.`
            : "All payloads delivered to your configured webhook.",
      });
    } catch (err) {
      showToast({
        type: "error",
        title: `Failed to send ${groupLabel} webhooks`,
        detail: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setBulkSendingGroup(null);
      setBulkProgress(null);
    }
  }

  const showingLlmErrorList =
    activeFilter === "NEEDS_REVIEW" && reviewSubFilter === "llm_error";

  const displayedLeads =
    activeFilter === "NEEDS_REVIEW" && reviewSubFilter !== "all"
      ? leads.filter((lead) =>
          reviewSubFilter === "llm_error"
            ? isLlmApiErrorLead(lead)
            : !isLlmApiErrorLead(lead)
        )
      : leads;

  async function handleRerunSingleLead(
    e: React.MouseEvent,
    lead: LeadRecord
  ) {
    e.stopPropagation();
    if (rerunningIds[lead.id] || rerunningAll) return;

    setRerunningIds((prev) => ({ ...prev, [lead.id]: true }));
    try {
      const res = await fetch(`/api/leads/${lead.id}/rerun`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast({
          type: "error",
          title: "Rerun failed",
          detail: data.error || `HTTP ${res.status}`,
        });
        return;
      }

      const updated = data.lead as LeadRecord;
      if (selectedLead?.id === updated.id) {
        setSelectedLead(updated);
      }
      await fetchLeads();

      showToast({
        type: data.extraction_failed ? "error" : "success",
        title: data.extraction_failed
          ? "Still hit an LLM API error"
          : "Lead reprocessed",
        detail: data.extraction_failed
          ? "Try rerunning again in a moment."
          : `New status: ${updated.status}`,
      });
    } catch (err) {
      showToast({
        type: "error",
        title: "Network error during rerun",
        detail: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setRerunningIds((prev) => {
        const next = { ...prev };
        delete next[lead.id];
        return next;
      });
    }
  }

  async function handleRerunAllLlmErrors() {
    if (rerunningAll || displayedLeads.length === 0) return;
    const targets = [...displayedLeads];
    setRerunningAll(true);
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

    await fetchLeads();
    setRerunningAll(false);
    setRerunAllProgress(null);

    showToast({
      type: stillFailed === 0 ? "success" : recovered > 0 ? "info" : "error",
      title:
        stillFailed === 0
          ? `Reran all ${recovered} leads`
          : `Recovered ${recovered} of ${targets.length} leads`,
      detail:
        stillFailed > 0
          ? `${stillFailed} still hit an LLM API error.`
          : "All LLM API error leads were reprocessed.",
    });
  }

  function handleExportCsv() {
    if (displayedLeads.length === 0) return;
    const flatRows = displayedLeads.map((l) => ({
      lead_id: l.id,
      created_at: l.created_at,
      status: l.status,
      source: l.source,
      external_id: l.external_id ?? "",
      contact_name: l.extracted?.contact_name ?? "",
      email: l.extracted?.email ?? "",
      company_name: l.extracted?.company_name ?? "",
      company_domain: l.extracted?.company_domain ?? "",
      intent: l.extracted?.intent ?? "",
      urgency: l.extracted?.urgency ?? "",
      budget: l.extracted?.budget ?? "",
      confidence_score: l.extracted?.confidence_score ?? "",
      summary: l.extracted?.summary ?? "",
      domain_valid: l.enrichment?.domain_valid ?? false,
      is_free_email: l.enrichment?.is_free_email ?? false,
      website_live: l.enrichment?.website_live ?? false,
      website_status_code: l.enrichment?.website_status_code ?? "",
      website_title: l.enrichment?.website_title ?? "",
      routing_reason: l.routing_reason,
      webhook_status: l.webhook_status,
    }));

    const csv = Papa.unparse(flatRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `leads_${activeFilter.toLowerCase()}_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleLeadUpdated(updated: LeadRecord) {
    setSelectedLead(updated);
    fetchLeads();
  }

  const curlSnippet = `curl -X POST ${origin}/api/ingest \\
  -H "Content-Type: application/json" \\
  -d '{
    "source": "email",
    "raw_text": "Hey team, I am Rohan from Linear (rohan@linear.app). Looking to automate our invoice processing ASAP. Budget around $8k, need something live next month."
  }'`;

  async function handleCopyCurl() {
    try {
      await navigator.clipboard.writeText(curlSnippet);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCopyEndpointUrl() {
    try {
      await navigator.clipboard.writeText(`${origin}/api/ingest`);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  const kpiCards: Array<{
    id: FilterStatus;
    label: string;
    count: number;
    icon: typeof Layers;
    accent: string;
    ring: string;
    iconBg: string;
  }> = [
    {
      id: "ALL",
      label: "Total Leads",
      count: counts.ALL,
      icon: Layers,
      accent: "text-slate-900",
      ring: "ring-slate-900/15 bg-white",
      iconBg: "bg-slate-100 text-slate-700",
    },
    {
      id: "AUTO_QUALIFIED",
      label: "Auto-Qualified",
      count: counts.AUTO_QUALIFIED,
      icon: Sparkles,
      accent: "text-emerald-700",
      ring: "ring-emerald-500/40 bg-emerald-50/30",
      iconBg: "bg-emerald-100/80 text-emerald-700",
    },
    {
      id: "NEEDS_REVIEW",
      label: "Needs Review",
      count: counts.NEEDS_REVIEW,
      icon: Clock,
      accent: "text-amber-700",
      ring: "ring-amber-500/40 bg-amber-50/30",
      iconBg: "bg-amber-100/80 text-amber-700",
    },
    {
      id: "APPROVED",
      label: "Approved",
      count: counts.APPROVED,
      icon: ShieldCheck,
      accent: "text-teal-700",
      ring: "ring-teal-500/40 bg-teal-50/30",
      iconBg: "bg-teal-100/80 text-teal-700",
    },
    {
      id: "REJECTED",
      label: "Rejected",
      count: counts.REJECTED,
      icon: XCircle,
      accent: "text-rose-700",
      ring: "ring-rose-500/40 bg-rose-50/30",
      iconBg: "bg-rose-100/80 text-rose-700",
    },
  ];

  return (
    <div className="min-h-screen text-slate-900">
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              LeadFlow
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-2xs transition ${
                webhookUrl
                  ? "border border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100/80"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  webhookUrl ? "bg-emerald-500" : "bg-slate-300"
                }`}
              />
              <Settings className="h-3.5 w-3.5" />
              {webhookUrl ? "Webhook Connected" : "Configure Webhook"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        {/* KPI Summary Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            const active = activeFilter === card.id;
            const pct =
              counts.ALL > 0 && card.id !== "ALL"
                ? `${Math.round((card.count / counts.ALL) * 100)}%`
                : null;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  setActiveFilter(card.id);
                  if (card.id !== "NEEDS_REVIEW") {
                    setReviewSubFilter("all");
                  }
                }}
                className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition-all ${
                  active
                    ? `border-transparent ring-2 shadow-sm ${card.ring}`
                    : "border-slate-200/80 bg-white hover:border-slate-300 hover:shadow-xs"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">
                    {card.label}
                  </span>
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-lg ${card.iconBg}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span
                    className={`text-2xl font-bold tracking-tight tabular-nums ${card.accent}`}
                  >
                    {card.count}
                  </span>
                  {pct && (
                    <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                      {pct}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </section>

        {/* Intake Panel */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 px-5 py-3">
            <div className="inline-flex rounded-xl bg-slate-200/60 p-1">
              <button
                type="button"
                onClick={() => setIntakeTab("single")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  intakeTab === "single"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Inbox className="h-3.5 w-3.5" />
                Single Lead
              </button>
              <button
                type="button"
                onClick={() => setIntakeTab("csv")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  intakeTab === "csv"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Bulk CSV
              </button>
              <button
                type="button"
                onClick={() => setIntakeTab("api")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  intakeTab === "api"
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                Webhook API
              </button>
            </div>
          </div>

          <div className="p-5">
            {intakeTab === "single" && (
              <SingleLeadForm onLeadIngested={fetchLeads} />
            )}
            {intakeTab === "csv" && (
              <CsvUploader onBatchComplete={fetchLeads} />
            )}
            {intakeTab === "api" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="rounded-md bg-emerald-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                      POST
                    </span>
                    <code className="truncate font-mono text-xs font-semibold text-slate-800">
                      {origin}/api/ingest
                    </code>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyEndpointUrl}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied URL
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy URL
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyCurl}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      {copiedCurl ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied cURL
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy cURL
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 shadow-inner">
                  {curlSnippet}
                </pre>
              </div>
            )}
          </div>
        </section>

        {/* Triage Queue Table */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs">
          {/* Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Triage Queue
                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums">
                  {displayedLeads.length}
                </span>
              </h2>

              {activeFilter === "NEEDS_REVIEW" && counts.NEEDS_REVIEW > 0 && (
                <button
                  type="button"
                  onClick={() => setReviewModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Sort Needs Review
                </button>
              )}

              {activeFilter === "NEEDS_REVIEW" && reviewSubFilter !== "all" && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                    reviewSubFilter === "llm_error"
                      ? "bg-rose-50 text-rose-700 ring-rose-600/20"
                      : "bg-amber-50 text-amber-800 ring-amber-600/20"
                  }`}
                >
                  {reviewSubFilter === "llm_error"
                    ? "LLM API Error"
                    : "Needs Human Review"}
                  <button
                    type="button"
                    onClick={() => setReviewSubFilter("all")}
                    className="ml-0.5 rounded-full p-0.5 hover:bg-black/5"
                    title="Clear Needs Review sub-filter"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}

              {/* Rerun All button appears ONLY when listing LLM API Error leads */}
              {showingLlmErrorList && displayedLeads.length > 0 && (
                <button
                  type="button"
                  disabled={rerunningAll}
                  onClick={handleRerunAllLlmErrors}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white shadow-2xs transition hover:bg-rose-700 disabled:opacity-60"
                >
                  {rerunningAll ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3 w-3" />
                  )}
                  {rerunningAll && rerunAllProgress
                    ? `Rerunning ${rerunAllProgress.done}/${rerunAllProgress.total}...`
                    : `Rerun All (${displayedLeads.length})`}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search contact, company, email..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-9 pr-3 text-xs text-slate-800 placeholder-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10 sm:w-60"
                />
              </div>

              <button
                type="button"
                onClick={fetchLeads}
                title="Refresh leads"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={displayedLeads.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Bulk Webhook Dispatch Bar — visible only when there are pending webhooks */}
          {pendingWebhooks.total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Webhook className="h-3.5 w-3.5 text-indigo-500" />
                Bulk Send Webhooks:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {pendingWebhooks.accepted > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(bulkSendingGroup)}
                    onClick={() => handleBulkWebhookSend("accepted")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {bulkSendingGroup === "accepted" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3 w-3" />
                    )}
                    {bulkSendingGroup === "accepted" && bulkProgress
                      ? `Sending ${bulkProgress.done}/${bulkProgress.total}...`
                      : `Send Accepted (${pendingWebhooks.accepted})`}
                  </button>
                )}

                {pendingWebhooks.review > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(bulkSendingGroup)}
                    onClick={() => handleBulkWebhookSend("review")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {bulkSendingGroup === "review" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3 w-3" />
                    )}
                    {bulkSendingGroup === "review" && bulkProgress
                      ? `Sending ${bulkProgress.done}/${bulkProgress.total}...`
                      : `Send Under Review (${pendingWebhooks.review})`}
                  </button>
                )}

                {pendingWebhooks.rejected > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(bulkSendingGroup)}
                    onClick={() => handleBulkWebhookSend("rejected")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/90 px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {bulkSendingGroup === "rejected" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3 w-3" />
                    )}
                    {bulkSendingGroup === "rejected" && bulkProgress
                      ? `Sending ${bulkProgress.done}/${bulkProgress.total}...`
                      : `Send Rejected (${pendingWebhooks.rejected})`}
                  </button>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Lead &amp; Summary</th>
                  <th className="px-4 py-3">Signal</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Webhook Action</th>
                  <th className="px-4 py-3 text-right">Trace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && leads.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-16 text-center text-sm text-slate-500"
                    >
                      <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-indigo-500" />
                      Loading leads from Supabase...
                    </td>
                  </tr>
                ) : displayedLeads.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-16 text-center text-sm text-slate-500"
                    >
                      No leads match this filter yet. Try one of the quick presets above!
                    </td>
                  </tr>
                ) : (
                  displayedLeads.map((lead) => {
                    const confPct = Math.round(
                      (lead.extracted?.confidence_score || 0) * 100
                    );
                    const isSending = Boolean(sendingWebhookIds[lead.id]);
                    return (
                      <tr
                        key={lead.id}
                        onClick={() => openLeadDrawer(lead, "top")}
                        className="group cursor-pointer transition-colors hover:bg-indigo-50/35"
                      >
                        {/* Lead & Summary -> opens top */}
                        <td className="px-5 py-3.5">
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200/80 text-xs font-bold text-slate-700 ring-1 ring-slate-200/80">
                              {getInitials(lead)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-900">
                                  {lead.extracted?.contact_name ||
                                    lead.extracted?.company_name ||
                                    "Unknown Sender"}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  • {timeAgo(lead.created_at)}
                                </span>
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {lead.extracted?.email || "No email"}
                                {lead.extracted?.company_name && (
                                  <span className="text-slate-400">
                                    {" "}
                                    • {lead.extracted.company_name}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 line-clamp-1 max-w-md text-xs text-slate-400">
                                {lead.extracted?.summary || lead.raw_text}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Signal (Clean Intent + Confidence Bar only) -> opens top of card */}
                        <td
                          className="px-4 py-3.5 transition-colors hover:bg-indigo-100/30"
                          title="Click to view full signal details"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLeadDrawer(lead, "top");
                          }}
                        >
                          <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-slate-700">
                            {lead.extracted?.intent || "UNKNOWN"}
                          </span>
                          <div className="mt-2 h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                confPct >= 75
                                  ? "bg-emerald-500"
                                  : confPct >= 45
                                  ? "bg-amber-500"
                                  : "bg-rose-400"
                              }`}
                              style={{ width: `${confPct}%` }}
                            />
                          </div>
                        </td>

                        {/* Live Verification (All 3 indicators clearly shown together) -> jumps to Live External Enrichment */}
                        <td
                          className="px-4 py-3.5 transition-colors hover:bg-indigo-100/30"
                          title="Jump to Live External Enrichment"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLeadDrawer(lead, "enrichment");
                          }}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                lead.enrichment?.domain_valid
                                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
                                  : "bg-slate-50 text-slate-400 ring-1 ring-slate-200/80"
                              }`}
                            >
                              <Mail className="h-3 w-3" />
                              {lead.enrichment?.domain_valid
                                ? "Domain Valid"
                                : "Invalid Domain"}
                            </span>
                            <span
                              className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                !lead.extracted?.email
                                  ? "bg-slate-50 text-slate-400 ring-1 ring-slate-200/80"
                                  : lead.enrichment?.is_free_email
                                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200/80"
                                  : "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80"
                              }`}
                            >
                              {!lead.extracted?.email
                                ? "No Email"
                                : lead.enrichment?.is_free_email
                                ? "Free Email"
                                : "Business Email"}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                lead.enrichment?.website_live
                                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
                                  : "bg-slate-50 text-slate-400 ring-1 ring-slate-200/80"
                              }`}
                            >
                              <Globe className="h-3 w-3" />
                              {lead.enrichment?.website_live
                                ? "Website Live"
                                : "No Website"}
                            </span>
                          </div>
                        </td>

                        {/* Triage Status -> jumps to Review / Status Actions */}
                        <td
                          className="px-4 py-3.5 transition-colors hover:bg-indigo-100/30"
                          title="Jump to Review & Status Actions"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLeadDrawer(lead, "status");
                          }}
                        >
                          <StatusPill status={lead.status} />
                        </td>

                        {/* Interactive Webhook Action Button (plus Rerun ONLY in LLM API Error view) */}
                        <td
                          className="px-4 py-3.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {showingLlmErrorList && (
                              <button
                                type="button"
                                disabled={
                                  Boolean(rerunningIds[lead.id]) || rerunningAll
                                }
                                onClick={(e) => handleRerunSingleLead(e, lead)}
                                title="Rerun extraction, enrichment, and triage for this lead"
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs transition hover:bg-rose-600 hover:text-white disabled:opacity-50"
                              >
                                {rerunningIds[lead.id] ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3 w-3" />
                                )}
                                {rerunningIds[lead.id] ? "Rerunning..." : "Rerun"}
                              </button>
                            )}
                            {webhookUrl && lead.webhook_status === "DELIVERED" ? (
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={(e) =>
                                handleInstantWebhookSend(e, lead)
                              }
                              title="Click to re-send webhook"
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-60"
                            >
                              {isSending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              {isSending ? "Sending..." : "Delivered"}
                            </button>
                          ) : webhookUrl && lead.webhook_status === "FAILED" ? (
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={(e) =>
                                handleInstantWebhookSend(e, lead)
                              }
                              title="Webhook failed — click to retry now"
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs transition hover:bg-rose-100 active:scale-[0.98] disabled:opacity-60"
                            >
                              {isSending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              {isSending ? "Retrying..." : "Failed · Retry"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={(e) =>
                                handleInstantWebhookSend(e, lead)
                              }
                              title="Click to send this lead to your outbound webhook immediately"
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50/90 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-2xs transition hover:border-indigo-300 hover:bg-indigo-600 hover:text-white active:scale-[0.98] disabled:opacity-60"
                            >
                              {isSending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3 w-3" />
                              )}
                              {isSending ? "Sending..." : "Send Webhook"}
                            </button>
                          )}
                          </div>
                        </td>

                        {/* Inspect -> jumps straight to bottom Execution Trace */}
                        <td
                          className="px-4 py-3.5 text-right transition-colors hover:bg-indigo-100/30"
                          title="Jump to Execution Trace"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLeadDrawer(lead, "trace");
                          }}
                        >
                          <span className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition group-hover:bg-indigo-100/70 group-hover:text-indigo-700">
                            Inspect
                            <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Floating Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xl shadow-slate-900/10 backdrop-blur-md">
          {toast.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          ) : toast.type === "error" ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          ) : (
            <Webhook className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900">{toast.title}</div>
            {toast.detail && (
              <p className="mt-0.5 text-xs text-slate-600">{toast.detail}</p>
            )}
          </div>
        </div>
      )}

      <LeadDetailDrawer
        lead={selectedLead}
        focusSection={drawerSection}
        focusNonce={drawerNonce}
        onClose={() => setSelectedLead(null)}
        onLeadUpdated={handleLeadUpdated}
      />

      <NeedsReviewModal
        open={reviewModalOpen}
        initialFilter={
          activeFilter === "NEEDS_REVIEW" ? reviewSubFilter : "all"
        }
        onClose={() => setReviewModalOpen(false)}
        onApplyFilter={(nextFilter) => {
          setActiveFilter("NEEDS_REVIEW");
          setReviewSubFilter(nextFilter);
        }}
        onInspectLead={(lead) => openLeadDrawer(lead, "top")}
        onLeadsChanged={fetchLeads}
      />

      <SettingsModal
        open={settingsOpen}
        initialUrl={webhookUrl}
        onClose={() => setSettingsOpen(false)}
        onSaved={(url) => {
          setWebhookUrl(url);
          showToast({
            type: "success",
            title: url ? "Outbound webhook saved" : "Outbound webhook cleared",
            detail: url || undefined,
          });
        }}
      />
    </div>
  );
}

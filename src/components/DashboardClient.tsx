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
} from "lucide-react";
import type { LeadRecord } from "@/lib/schemas";
import { SingleLeadForm } from "./SingleLeadForm";
import { CsvUploader } from "./CsvUploader";
import { SettingsModal } from "./SettingsModal";
import { LeadDetailDrawer, StatusPill } from "./LeadDetailDrawer";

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

export function DashboardClient() {
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [counts, setCounts] = useState<StatusCounts>({
    ALL: 0,
    AUTO_QUALIFIED: 0,
    NEEDS_REVIEW: 0,
    APPROVED: 0,
    REJECTED: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterStatus>("ALL");
  const [search, setSearch] = useState("");
  const [intakeTab, setIntakeTab] = useState<"single" | "csv" | "api">(
    "single"
  );
  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);
  const [origin, setOrigin] = useState("https://your-app.vercel.app");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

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

  function handleExportCsv() {
    if (leads.length === 0) return;
    const flatRows = leads.map((l) => ({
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

  const filterTabs: Array<{ id: FilterStatus; label: string }> = [
    { id: "ALL", label: "All" },
    { id: "AUTO_QUALIFIED", label: "Auto-Qualified" },
    { id: "NEEDS_REVIEW", label: "Needs Review" },
    { id: "APPROVED", label: "Approved" },
    { id: "REJECTED", label: "Rejected" },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white shadow-xs">
              LT
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                LeadTriage Pipeline
              </h1>
              <p className="text-xs text-slate-500">
                Messy Lead Intake • LLM Extraction • Live Enrichment • Triage
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium shadow-xs transition ${
                webhookUrl
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              {webhookUrl ? "Webhook Connected" : "Configure Webhook"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Intake Section */}
        <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 pt-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIntakeTab("single")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  intakeTab === "single"
                    ? "border-indigo-600 text-indigo-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Inbox className="h-3.5 w-3.5" />
                Single Lead Form
              </button>
              <button
                type="button"
                onClick={() => setIntakeTab("csv")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  intakeTab === "csv"
                    ? "border-indigo-600 text-indigo-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Bulk CSV Upload
              </button>
              <button
                type="button"
                onClick={() => setIntakeTab("api")}
                className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                  intakeTab === "api"
                    ? "border-indigo-600 text-indigo-600"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                Webhook API
              </button>
            </div>
            <span className="hidden pb-2 text-[11px] font-medium text-emerald-700 sm:inline">
              Open Access • No Login Required
            </span>
          </div>

          <div className="p-5">
            {intakeTab === "single" && (
              <SingleLeadForm onLeadIngested={fetchLeads} />
            )}
            {intakeTab === "csv" && (
              <CsvUploader onBatchComplete={fetchLeads} />
            )}
            {intakeTab === "api" && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600">
                  Push leads directly from any external system or terminal to{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-indigo-700">
                    POST {origin}/api/ingest
                  </code>
                </p>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 font-mono text-xs text-slate-100">
{`curl -X POST ${origin}/api/ingest \\
  -H "Content-Type: application/json" \\
  -d '{
    "source": "email",
    "raw_text": "Hey team, I am Rohan from Stripe (rohan@stripe.com). Looking to automate our invoice processing ASAP. Budget around $8k, need something live next month."
  }'`}
                </pre>
              </div>
            )}
          </div>
        </section>

        {/* Triage Queue & Dashboard */}
        <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
          {/* Filters & Actions Toolbar */}
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {filterTabs.map((tab) => {
                const active = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-white text-slate-600"
                      }`}
                    >
                      {counts[tab.id]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search leads..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none sm:w-52"
                />
              </div>

              <button
                type="button"
                onClick={fetchLeads}
                title="Refresh leads"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                Refresh
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={leads.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV ({leads.length})
              </button>
            </div>
          </div>

          {error && (
            <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Lead / Contact</th>
                  <th className="px-4 py-3">Intent &amp; Urgency</th>
                  <th className="px-4 py-3">Live Verification</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Webhook</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && leads.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      Loading leads from database...
                    </td>
                  </tr>
                ) : leads.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-12 text-center text-sm text-slate-500"
                    >
                      No leads found for this view. Try submitting one of the
                      sample presets above!
                    </td>
                  </tr>
                ) : (
                  leads.map((lead) => (
                    <tr
                      key={lead.id}
                      onClick={() => setSelectedLead(lead)}
                      className="cursor-pointer transition hover:bg-indigo-50/40"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {lead.extracted?.contact_name ||
                            lead.extracted?.company_name ||
                            "Unknown Sender"}
                        </div>
                        <div className="text-xs text-slate-500">
                          {lead.extracted?.email || "No email"} •{" "}
                          {lead.extracted?.company_name || "No company"}
                        </div>
                        <div className="mt-0.5 line-clamp-1 max-w-md text-xs text-slate-400">
                          {lead.extracted?.summary || lead.raw_text}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            {lead.extracted?.intent || "UNKNOWN"}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              lead.extracted?.urgency === "HIGH"
                                ? "bg-rose-100 text-rose-700"
                                : lead.extracted?.urgency === "MEDIUM"
                                ? "bg-amber-100 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {lead.extracted?.urgency || "LOW"}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          Conf:{" "}
                          {Math.round(
                            (lead.extracted?.confidence_score || 0) * 100
                          )}
                          % • {lead.source}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              lead.enrichment?.domain_valid
                                ? "text-emerald-700"
                                : "text-slate-400"
                            }`}
                          >
                            <Mail className="h-3.5 w-3.5" />
                            {lead.enrichment?.domain_valid
                              ? lead.enrichment?.is_free_email
                                ? "Free Email"
                                : "MX Verified"
                              : "No MX"}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 ${
                              lead.enrichment?.website_live
                                ? "text-emerald-700"
                                : "text-slate-400"
                            }`}
                          >
                            <Globe className="h-3.5 w-3.5" />
                            {lead.enrichment?.website_live
                              ? `Site Live (${lead.enrichment.website_status_code})`
                              : "Site Unverified"}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={lead.status} />
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                            lead.webhook_status === "DELIVERED"
                              ? "bg-emerald-50 text-emerald-700"
                              : lead.webhook_status === "FAILED"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          <Webhook className="h-3 w-3" />
                          {lead.webhook_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600">
                          Trace
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <LeadDetailDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onLeadUpdated={handleLeadUpdated}
      />

      <SettingsModal
        open={settingsOpen}
        initialUrl={webhookUrl}
        onClose={() => setSettingsOpen(false)}
        onSaved={(url) => setWebhookUrl(url)}
      />
    </div>
  );
}

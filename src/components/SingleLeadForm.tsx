"use client";

import { useState } from "react";
import { Loader2, Send, Sparkles, CheckCircle2, AlertTriangle } from "lucide-react";
import { SAMPLE_PRESETS } from "./presets";

interface SingleLeadFormProps {
  onLeadIngested: () => void;
}

interface IngestFeedback {
  type: "success" | "error";
  message: string;
  status?: string;
  routingReason?: string;
  duplicate?: boolean;
}

export function SingleLeadForm({ onLeadIngested }: SingleLeadFormProps) {
  const [source, setSource] = useState<string>("email");
  const [rawText, setRawText] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<IngestFeedback | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rawText.trim()) {
      setFeedback({
        type: "error",
        message: "Please enter or paste a lead message before submitting.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, raw_text: rawText }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error || "Failed to process lead.",
        });
        return;
      }

      setFeedback({
        type: "success",
        message: data.duplicate
          ? "Duplicate lead detected — returned existing record."
          : "Lead processed and triaged successfully.",
        status: data.status,
        routingReason: data.routing_reason,
        duplicate: data.duplicate,
      });
      setRawText("");
      onLeadIngested();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
          <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
          Try a sample:
        </span>
        {SAMPLE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              setSource(preset.source);
              setRawText(preset.raw_text);
              setFeedback(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <span>{preset.label}</span>
            <span className="text-[10px] text-slate-400">({preset.badge})</span>
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Source Channel
          </label>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 shadow-xs focus:border-indigo-500 focus:outline-none sm:w-48"
          >
            <option value="email">Email</option>
            <option value="form">Contact Form</option>
            <option value="dm">Direct Message (DM)</option>
            <option value="transcript">Call Transcript</option>
          </select>
        </div>

        <textarea
          rows={4}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="Paste unstructured lead text here (messy email, half-filled form, DM, or transcript)..."
          className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-800 placeholder-slate-400 shadow-xs focus:border-indigo-500 focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Runs live LLM extraction, DNS/MX &amp; website checks, deterministic routing, and auto-webhook delivery.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processing Lead...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Ingest &amp; Triage Lead
              </>
            )}
          </button>
        </div>
      </form>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <div>
            <div className="font-medium">
              {feedback.message}{" "}
              {feedback.status && (
                <span className="ml-1 rounded bg-white/80 px-1.5 py-0.5 text-xs font-semibold">
                  {feedback.status}
                </span>
              )}
            </div>
            {feedback.routingReason && (
              <p className="mt-0.5 text-xs opacity-90">{feedback.routingReason}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

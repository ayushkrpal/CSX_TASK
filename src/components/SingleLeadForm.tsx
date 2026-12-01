"use client";

import { useState } from "react";
import {
  Loader2,
  Send,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Mail,
  FileText,
  MessageSquare,
  PhoneCall,
  X,
} from "lucide-react";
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

const SOURCE_OPTIONS = [
  { id: "email", label: "Email", icon: Mail },
  { id: "form", label: "Contact Form", icon: FileText },
  { id: "dm", label: "Direct Message", icon: MessageSquare },
  { id: "transcript", label: "Transcript", icon: PhoneCall },
] as const;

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
      {/* Sample Presets Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
          Quick test presets:
        </span>
        {SAMPLE_PRESETS.map((preset) => {
          const dotColor =
            preset.id === "qualified"
              ? "bg-emerald-500"
              : preset.id === "review"
              ? "bg-amber-500"
              : "bg-rose-500";
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setSource(preset.source);
                setRawText(preset.raw_text);
                setFeedback(null);
              }}
              className="group inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
              <span>{preset.label}</span>
              <span className="text-[11px] text-slate-400 group-hover:text-indigo-500">
                {preset.badge}
              </span>
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Source Channel Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 mr-1">
            Source:
          </span>
          {SOURCE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = source === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSource(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-slate-900 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Message Input */}
        <div className="relative">
          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Paste unstructured lead text here (messy email, half-filled form, DM, or call transcript)..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-sm leading-relaxed text-slate-800 placeholder-slate-400 shadow-inner transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-500/10"
          />
          {rawText.length > 0 && (
            <span className="pointer-events-none absolute bottom-2.5 right-3 font-mono text-[10px] text-slate-400">
              {rawText.length} characters
            </span>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          {rawText.length > 0 && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setRawText("");
                setFeedback(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing &amp; Triaging...
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                Ingest &amp; Triage Lead
              </>
            )}
          </button>
        </div>
      </form>

      {feedback && (
        <div
          className={`flex items-start gap-3 rounded-xl border p-3.5 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-950"
              : "border-rose-200 bg-rose-50/80 text-rose-950"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-xs">
              <span>{feedback.message}</span>
              {feedback.status && (
                <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold shadow-2xs ring-1 ring-slate-200">
                  {feedback.status}
                </span>
              )}
            </div>
            {feedback.routingReason && (
              <p className="mt-1 text-xs leading-relaxed opacity-85">
                {feedback.routingReason}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

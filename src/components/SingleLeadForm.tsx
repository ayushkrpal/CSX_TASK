"use client";

import { useState, useEffect, useRef } from "react";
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
  Mic,
  Square,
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

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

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
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    if (win.SpeechRecognition || win.webkitSpeechRecognition) {
      setVoiceSupported(true);
    }
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  function stopVoice() {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
    setInterimText("");
  }

  function toggleVoice() {
    if (listening) {
      stopVoice();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    setFeedback(null);
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || "";
        if (res.isFinal) {
          finalChunk += transcript;
        } else {
          interimChunk += transcript;
        }
      }
      if (finalChunk.trim()) {
        setRawText((prev) => {
          const prefix = prev.trim().length > 0 ? `${prev.trim()} ` : "";
          return `${prefix}${finalChunk.trim()}`;
        });
      }
      setInterimText(interimChunk);
    };

    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setFeedback({
          type: "error",
          message:
            "Microphone access was blocked. Allow microphone permission in your browser and try again.",
        });
      } else if (event.error !== "aborted" && event.error !== "no-speech") {
        setFeedback({
          type: "error",
          message: `Voice input error: ${event.error}`,
        });
      }
      stopVoice();
    };

    recognition.onend = () => {
      setListening(false);
      setInterimText("");
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      stopVoice();
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (listening) stopVoice();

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

  const displayedText = interimText
    ? `${rawText}${rawText && !rawText.endsWith(" ") ? " " : ""}${interimText}`
    : rawText;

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
                if (listening) stopVoice();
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
          <span className="mr-1 text-xs font-semibold text-slate-500">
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
            value={displayedText}
            onChange={(e) => {
              if (listening) stopVoice();
              setRawText(e.target.value);
            }}
            placeholder={
              listening
                ? "Listening... speak your lead message clearly."
                : "Paste unstructured lead text here, or click Voice Input to dictate..."
            }
            className={`w-full rounded-xl border p-3.5 text-sm leading-relaxed text-slate-800 placeholder-slate-400 shadow-inner transition focus:bg-white focus:outline-none focus:ring-4 ${
              listening
                ? "border-rose-400 bg-rose-50/30 focus:border-rose-500 focus:ring-rose-500/15"
                : "border-slate-200 bg-slate-50/50 focus:border-indigo-500 focus:ring-indigo-500/10"
            }`}
          />
          {displayedText.length > 0 && (
            <span className="pointer-events-none absolute bottom-2.5 right-3 font-mono text-[10px] text-slate-400">
              {displayedText.length} characters
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {voiceSupported && (
            <button
              type="button"
              disabled={submitting}
              onClick={toggleVoice}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                listening
                  ? "bg-rose-600 text-white shadow-sm shadow-rose-600/25 hover:bg-rose-700"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              {listening ? (
                <>
                  <Square className="h-3 w-3 fill-current animate-pulse" />
                  Stop Listening
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5 text-indigo-600" />
                  Voice Input
                </>
              )}
            </button>
          )}

          {displayedText.length > 0 && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (listening) stopVoice();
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
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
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

"use client";

import { useState, useRef } from "react";
import Papa from "papaparse";
import {
  Upload,
  Download,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  FileSpreadsheet,
} from "lucide-react";
import { SAMPLE_CSV_CONTENT } from "./presets";

interface CsvUploaderProps {
  onBatchComplete: () => void;
}

interface CsvRowStatus {
  rowNumber: number;
  external_id: string;
  source: string;
  preview: string;
  state: "queued" | "processing" | "done" | "error";
  leadStatus?: string;
  duplicate?: boolean;
  error?: string;
}

const CONCURRENCY = 2;
const PACING_DELAY_MS = 450;
const MAX_ROWS = 100;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function CsvUploader({ onBatchComplete }: CsvUploaderProps) {
  const [rows, setRows] = useState<CsvRowStatus[]>([]);
  const [headerError, setHeaderError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function downloadSampleCsv() {
    const blob = new Blob([SAMPLE_CSV_CONTENT], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sample_leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function processFile(file: File) {
    setHeaderError(null);
    setRows([]);
    setFileName(file.name);

    if (file.size > 2 * 1024 * 1024) {
      setHeaderError("CSV file exceeds 2MB size limit.");
      return;
    }

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim().toLowerCase(),
      complete: async (results) => {
        const fields = results.meta.fields || [];
        if (!fields.includes("raw_text") || !fields.includes("source")) {
          setHeaderError(
            `Missing required CSV headers. Found [${fields.join(
              ", "
            )}], but required columns are: source, raw_text (and optional external_id).`
          );
          return;
        }

        const rawRows = results.data;
        if (rawRows.length === 0) {
          setHeaderError("CSV file has headers but contains 0 data rows.");
          return;
        }

        if (rawRows.length > MAX_ROWS) {
          setHeaderError(
            `CSV contains ${rawRows.length} rows. Maximum supported per batch is ${MAX_ROWS} rows.`
          );
          return;
        }

        const initialRows: CsvRowStatus[] = rawRows.map((r, idx) => ({
          rowNumber: idx + 1,
          external_id: (r.external_id || "").trim(),
          source: (r.source || "csv").trim() || "csv",
          preview: (r.raw_text || "").trim().slice(0, 80) || "(empty raw_text)",
          state: "queued",
        }));

        setRows(initialRows);
        await processBatch(rawRows, initialRows);
      },
      error: (err) => {
        setHeaderError(`CSV parse error: ${err.message}`);
      },
    });
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragActive(false);
    if (processing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  }

  async function processBatch(
    rawRows: Array<Record<string, string>>,
    initialStatuses: CsvRowStatus[]
  ) {
    setProcessing(true);
    let nextIndex = 0;

    async function worker() {
      while (nextIndex < rawRows.length) {
        const idx = nextIndex++;
        const raw = rawRows[idx];
        const rawText = typeof raw.raw_text === "string" ? raw.raw_text : "";
        const source = (raw.source || "csv").trim() || "csv";
        const externalId = (raw.external_id || "").trim() || null;

        setRows((prev) =>
          prev.map((item, i) =>
            i === idx ? { ...item, state: "processing" } : item
          )
        );

        if (!rawText.trim()) {
          setRows((prev) =>
            prev.map((item, i) =>
              i === idx
                ? {
                    ...item,
                    state: "error",
                    error: "Row skipped: raw_text is empty.",
                  }
                : item
            )
          );
          continue;
        }

        try {
          const res = await fetch("/api/ingest", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              source,
              raw_text: rawText,
              external_id: externalId,
            }),
          });
          const data = await res.json();

          if (!res.ok) {
            setRows((prev) =>
              prev.map((item, i) =>
                i === idx
                  ? {
                      ...item,
                      state: "error",
                      error: data.error || `HTTP ${res.status}`,
                    }
                  : item
              )
            );
          } else {
            setRows((prev) =>
              prev.map((item, i) =>
                i === idx
                  ? {
                      ...item,
                      state: "done",
                      leadStatus: data.status,
                      duplicate: Boolean(data.duplicate),
                    }
                  : item
              )
            );
          }
        } catch (err) {
          setRows((prev) =>
            prev.map((item, i) =>
              i === idx
                ? {
                    ...item,
                    state: "error",
                    error:
                      err instanceof Error ? err.message : "Network error",
                  }
                : item
            )
          );
        }

        if (nextIndex < rawRows.length) {
          await sleep(PACING_DELAY_MS);
        }
      }
    }

    const workers = Array.from(
      { length: Math.min(CONCURRENCY, initialStatuses.length) },
      () => worker()
    );
    await Promise.all(workers);
    setProcessing(false);
    onBatchComplete();
  }

  const completedCount = rows.filter(
    (r) => r.state === "done" || r.state === "error"
  ).length;
  const errorCount = rows.filter((r) => r.state === "error").length;
  const progressPct =
    rows.length > 0 ? Math.round((completedCount / rows.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-start justify-between gap-4 rounded-xl border-2 border-dashed p-5 transition sm:flex-row sm:items-center ${
          dragActive
            ? "border-indigo-400 bg-indigo-50/60"
            : "border-slate-200 bg-slate-50/60 hover:border-slate-300"
        }`}
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-indigo-600 shadow-xs ring-1 ring-slate-200">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-800">
              Drop a CSV file here or browse
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Columns:{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
                source
              </code>{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
                raw_text
              </code>{" "}
              <span className="text-slate-400">+ optional</span>{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
                external_id
              </code>
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Controlled concurrency ({CONCURRENCY} parallel, {PACING_DELAY_MS}ms pacing) • Malformed rows isolated cleanly
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={downloadSampleCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Sample CSV
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700">
            <Upload className="h-3.5 w-3.5" />
            {processing ? "Processing..." : "Upload CSV"}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              disabled={processing}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {headerError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{headerError}</span>
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>
              Batch <span className="font-semibold text-slate-900">{fileName}</span> —{" "}
              <span className="tabular-nums font-semibold">
                {completedCount}/{rows.length}
              </span>{" "}
              processed
              {errorCount > 0 && (
                <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600">
                  {errorCount} isolated row error{errorCount > 1 ? "s" : ""}
                </span>
              )}
            </span>
            <span className="font-mono font-semibold text-indigo-600">
              {progressPct}%
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-indigo-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-100 text-xs">
            {rows.map((row) => (
              <div
                key={row.rowNumber}
                className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50/70"
              >
                <div className="min-w-0 flex-1 flex items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-400">
                    #{row.rowNumber}
                  </span>
                  {row.external_id && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                      {row.external_id}
                    </span>
                  )}
                  <span className="truncate text-slate-700">{row.preview}</span>
                </div>

                <div className="shrink-0">
                  {row.state === "queued" && (
                    <span className="text-slate-400">Queued</span>
                  )}
                  {row.state === "processing" && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-indigo-600">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Processing
                    </span>
                  )}
                  {row.state === "done" && (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {row.leadStatus}
                      {row.duplicate ? " (Duplicate)" : ""}
                    </span>
                  )}
                  {row.state === "error" && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-rose-600">
                      <XCircle className="h-3.5 w-3.5" />
                      {row.error}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

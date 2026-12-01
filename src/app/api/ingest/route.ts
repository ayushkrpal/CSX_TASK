import { NextResponse } from "next/server";
import { runLeadPipeline } from "@/lib/pipeline";
import { IngestRequestSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const maxDuration = 60;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Invalid JSON body.",
        details: "Request body must be valid JSON with a non-empty string field 'raw_text'.",
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      {
        error: "Invalid request payload.",
        details: "Expected a JSON object containing 'raw_text'.",
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const parsed = IngestRequestSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error: firstIssue?.message || "Invalid request payload.",
        issues: parsed.error.issues.map((i) => ({
          field: i.path.join(".") || "body",
          message: i.message,
        })),
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    const result = await runLeadPipeline(parsed.data);
    return NextResponse.json(
      {
        lead_id: result.lead_id,
        status: result.status,
        extracted: result.extracted,
        enrichment: result.enrichment,
        routing_reason: result.routing_reason,
        duplicate: result.duplicate,
        webhook_status: result.webhook_status,
      },
      { status: result.duplicate ? 200 : 201, headers: CORS_HEADERS }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal server error";
    console.error("[POST /api/ingest] Pipeline error:", message);
    return NextResponse.json(
      { error: "Failed to process lead.", details: message },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

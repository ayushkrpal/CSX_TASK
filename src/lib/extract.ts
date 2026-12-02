import { ExtractedLeadSchema, type ExtractedLead } from "./schemas";
import { isFreeEmailDomain, sanitizeDomain } from "./security";

export interface ExtractionOutcome {
  extracted: ExtractedLead;
  provider: string;
  retried: boolean;
  failed: boolean;
  error?: string;
}

const SYSTEM_PROMPT = `You are a strict B2B lead extraction engine.
Given an unstructured inbound message (from email, contact form, DM, or call transcript), extract ONLY factual information present in the text.

Return ONLY a valid JSON object matching this exact schema:
{
  "contact_name": string | null,
  "email": string | null,
  "company_name": string | null,
  "company_domain": string | null,
  "intent": "SALES" | "PARTNERSHIP" | "SUPPORT" | "SPAM" | "UNKNOWN",
  "urgency": "HIGH" | "MEDIUM" | "LOW",
  "budget": string | null,
  "summary": string,
  "confidence_score": number (between 0 and 1),
  "missing_fields": string[]
}

STRICT RULES:
1. NEVER hallucinate or guess missing details. If a field is not explicitly present in the message, return null.
2. If the message explicitly mentions a website or domain (e.g., "udemy.com", "https://acme.io", "www.company.co"), ALWAYS extract its clean domain into company_domain. Do not invent a company_domain from a personal email like gmail.com or yahoo.com. If no website is explicitly mentioned and the sender uses a corporate email like neha@freightpulse.com, you may extract "freightpulse.com" as company_domain.
3. List every null field among ["contact_name", "email", "company_name", "company_domain", "budget"] inside "missing_fields".
4. Classify obvious promotional blasts, scams, gibberish, or irrelevant messages as intent "SPAM".
5. Classify existing-customer bugs, billing issues, or help tickets as intent "SUPPORT".
6. Keep "summary" to 1-2 concise factual sentences.
7. Output raw JSON only, with no markdown fences or commentary.`;

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function normalizeNullableString(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === "null" ||
    trimmed.toLowerCase() === "none" ||
    trimmed.toLowerCase() === "n/a" ||
    trimmed.toLowerCase() === "unknown"
  ) {
    return null;
  }
  return trimmed;
}

const EXPLICIT_DOMAIN_REGEX =
  /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.(?:ac\.in|co\.uk|co\.in|com\.au|com|io|ai|co|org|net|app|dev|tech|in|uk|us|ca|de|fr|edu|gov|xyz|cloud|software|agency|studio|shop|store|site|me|tv|gg|vc|so|to|ly|sh|ch|eu|au|sg|jp|kr))\b/i;

function extractExplicitDomainFromText(rawText: string): string | null {
  // Strip email addresses first so email domains are not mistaken for explicit websites
  const withoutEmails = rawText.replace(
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,
    " "
  );
  const match = withoutEmails.match(EXPLICIT_DOMAIN_REGEX);
  if (!match?.[1]) return null;
  const cleaned = sanitizeDomain(match[1]);
  if (!cleaned || isFreeEmailDomain(cleaned)) return null;
  return cleaned;
}

function normalizeRawExtraction(parsed: unknown, rawText?: string): unknown {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return parsed;
  }
  const obj = parsed as Record<string, unknown>;
  const contact_name = normalizeNullableString(obj.contact_name);
  const email = normalizeNullableString(obj.email);
  const company_name = normalizeNullableString(obj.company_name);
  let company_domain = normalizeNullableString(obj.company_domain);
  if (!company_domain && rawText) {
    company_domain = extractExplicitDomainFromText(rawText);
  }
  const budget = normalizeNullableString(obj.budget);

  const computedMissing = new Set<string>(
    Array.isArray(obj.missing_fields)
      ? obj.missing_fields.filter((x): x is string => typeof x === "string")
      : []
  );

  const checkNullFields: Array<[string, string | null]> = [
    ["contact_name", contact_name],
    ["email", email],
    ["company_name", company_name],
    ["company_domain", company_domain],
    ["budget", budget],
  ];

  for (const [key, value] of checkNullFields) {
    if (value === null) {
      computedMissing.add(key);
    } else {
      computedMissing.delete(key);
    }
  }

  let confidence: unknown = obj.confidence_score;
  if (typeof confidence === "string") {
    const num = Number(confidence);
    if (!Number.isNaN(num)) confidence = num;
  }
  if (typeof confidence === "number") {
    const scaled =
      confidence > 1 && confidence <= 100 ? confidence / 100 : confidence;
    confidence = Math.max(0, Math.min(1, Number(scaled.toFixed(2))));
  }

  return {
    contact_name,
    email,
    company_name,
    company_domain,
    intent:
      typeof obj.intent === "string" ? obj.intent.trim().toUpperCase() : obj.intent,
    urgency:
      typeof obj.urgency === "string"
        ? obj.urgency.trim().toUpperCase()
        : obj.urgency,
    budget,
    summary:
      typeof obj.summary === "string" && obj.summary.trim()
        ? obj.summary.trim()
        : "Inbound lead message received.",
    confidence_score: confidence,
    missing_fields: Array.from(computedMissing),
  };
}

const DEFAULT_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
];

async function callGeminiModel(
  apiKey: string,
  model: string,
  userPrompt: string
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Gemini (${model}) HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error(`Gemini (${model}) returned empty response text`);
    }
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function callGemini(
  userPrompt: string
): Promise<{ text: string; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

  const preferred = process.env.GEMINI_MODEL?.trim();
  const candidates = Array.from(
    new Set([
      ...(preferred ? [preferred] : []),
      ...DEFAULT_GEMINI_MODELS,
    ])
  );

  let lastErr: Error = new Error("All Gemini models failed");
  for (const model of candidates) {
    try {
      const text = await callGeminiModel(apiKey, model, userPrompt);
      return { text, model };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr;
}

const DEFAULT_GROQ_MODELS = [
  "openai/gpt-oss-20b",
  "qwen/qwen3.8-27b",
  "openai/gpt-oss-120b",
];

async function callGroqModel(
  apiKey: string,
  model: string,
  userPrompt: string
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Groq (${model}) HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content;
    if (!text) {
      throw new Error(`Groq (${model}) returned empty response content`);
    }
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function callGroq(
  userPrompt: string
): Promise<{ text: string; model: string }> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY not configured");

  const preferred = process.env.GROQ_MODEL?.trim();
  const candidates = Array.from(
    new Set([...(preferred ? [preferred] : []), ...DEFAULT_GROQ_MODELS])
  );

  let lastErr: Error = new Error("All Groq models failed");
  for (const model of candidates) {
    try {
      const text = await callGroqModel(apiKey, model, userPrompt);
      return { text, model };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr;
}

async function invokeConfiguredLlm(
  prompt: string
): Promise<{ text: string; provider: string }> {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);

  if (!hasGemini && !hasGroq) {
    throw new Error(
      "No LLM API key configured. Set GEMINI_API_KEY or GROQ_API_KEY in environment variables."
    );
  }

  if (hasGemini) {
    try {
      const { text, model } = await callGemini(prompt);
      return { text, provider: `gemini:${model}` };
    } catch (geminiErr) {
      if (hasGroq) {
        const { text, model } = await callGroq(prompt);
        return { text, provider: `groq:${model}` };
      }
      throw geminiErr;
    }
  }

  const { text, model } = await callGroq(prompt);
  return { text, provider: `groq:${model}` };
}

function buildFallbackExtraction(rawText: string): ExtractedLead {
  const snippet = rawText.trim().slice(0, 140);
  return {
    contact_name: null,
    email: null,
    company_name: null,
    company_domain: null,
    intent: "UNKNOWN",
    urgency: "LOW",
    budget: null,
    summary: `Automatic extraction unavailable; manual review required. Preview: "${snippet}"`,
    confidence_score: 0,
    missing_fields: [
      "contact_name",
      "email",
      "company_name",
      "company_domain",
      "budget",
    ],
  };
}

export async function extractLeadWithValidation(
  rawText: string,
  source: string
): Promise<ExtractionOutcome> {
  const basePrompt = `Source channel: ${source}\n\nRaw message:\n"""\n${rawText}\n"""`;
  let lastError = "Unknown extraction error";
  let providerUsed = "none";

  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt =
      attempt === 1
        ? basePrompt
        : `${basePrompt}\n\nYour previous response failed JSON schema validation with error: ${lastError}. Return ONLY a strictly valid JSON object matching the schema.`;

    try {
      const { text, provider } = await invokeConfiguredLlm(prompt);
      providerUsed = provider;
      const cleaned = stripCodeFences(text);
      const parsedJson = JSON.parse(cleaned);
      const normalized = normalizeRawExtraction(parsedJson, rawText);
      const validated = ExtractedLeadSchema.safeParse(normalized);

      if (validated.success) {
        return {
          extracted: validated.data,
          provider: providerUsed,
          retried: attempt > 1,
          failed: false,
        };
      }

      lastError = validated.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    extracted: buildFallbackExtraction(rawText),
    provider: providerUsed,
    retried: true,
    failed: true,
    error: lastError,
  };
}

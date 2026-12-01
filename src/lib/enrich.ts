import dns from "node:dns/promises";
import type { EnrichmentResult, ExtractedLead } from "./schemas";
import {
  assertSafePublicUrl,
  extractEmailDomain,
  isFreeEmailDomain,
  sanitizeDomain,
} from "./security";

const WEBSITE_TIMEOUT_MS = 5000;
const MAX_HTML_BYTES = 65536;

function decodeBasicHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BOT_INTERSTITIAL_TITLES = [
  "just a moment",
  "attention required",
  "checking your browser",
  "verify you are human",
  "access denied",
  "ddos-guard",
  "robot or human",
  "one more step",
  "please wait",
];

function isBotChallengeTitle(title: string): boolean {
  const lower = title.trim().toLowerCase();
  return BOT_INTERSTITIAL_TITLES.some((pattern) => lower.includes(pattern));
}

function parseTitleFromHtml(html: string): {
  title: string | null;
  wasBotInterstitial: boolean;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch?.[1] ? decodeBasicHtmlEntities(titleMatch[1]) : "";

  if (rawTitle) {
    if (isBotChallengeTitle(rawTitle)) {
      return { title: null, wasBotInterstitial: true };
    }
    return { title: rawTitle.slice(0, 200), wasBotInterstitial: false };
  }

  // Fallback to OpenGraph / Twitter title meta tags when <title> is empty
  const ogMatch =
    html.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    ) ||
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i
    ) ||
    html.match(
      /<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)["']/i
    );

  const metaTitle = ogMatch?.[1] ? decodeBasicHtmlEntities(ogMatch[1]) : "";
  if (metaTitle && !isBotChallengeTitle(metaTitle)) {
    return { title: metaTitle.slice(0, 200), wasBotInterstitial: false };
  }

  return { title: null, wasBotInterstitial: false };
}

async function readLimitedText(
  response: Response,
  maxBytes: number
): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let result = "";

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      total += value.byteLength;
      result += decoder.decode(value, { stream: true });
      if (result.toLowerCase().includes("</head>")) {
        break;
      }
    }
    result += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }

  return result;
}

async function checkMxRecords(domain: string): Promise<{
  valid: boolean;
  error?: string;
}> {
  try {
    const records = await dns.resolveMx(domain);
    if (records && records.length > 0) {
      return { valid: true };
    }
    return { valid: false, error: `No MX records found for ${domain}` };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return {
      valid: false,
      error: `DNS MX lookup failed for ${domain}${code ? ` (${code})` : ""}`,
    };
  }
}

async function checkWebsiteLive(domain: string): Promise<{
  live: boolean;
  statusCode: number | null;
  title: string | null;
  error?: string;
}> {
  const targetUrl = `https://${domain}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBSITE_TIMEOUT_MS);

  try {
    let currentUrl = (await assertSafePublicUrl(targetUrl)).toString();
    let response: Response | null = null;

    // Follow up to 3 redirects manually so every hop is SSRF-checked
    for (let hop = 0; hop < 4; hop++) {
      response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "LeadTriageBot/1.0 (+https://vercel.app)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get("location")
      ) {
        const nextHref = new URL(
          response.headers.get("location")!,
          currentUrl
        ).toString();
        await response.body?.cancel().catch(() => {});
        currentUrl = (await assertSafePublicUrl(nextHref)).toString();
        continue;
      }
      break;
    }

    if (!response) {
      return {
        live: false,
        statusCode: null,
        title: null,
        error: `No HTTP response received from ${domain}`,
      };
    }

    const statusCode = response.status;
    const live = statusCode >= 200 && statusCode < 400;
    let title: string | null = null;
    let interstitialNote: string | undefined;

    const contentType = response.headers.get("content-type") || "";
    if (contentType.toLowerCase().includes("text/html")) {
      const html = await readLimitedText(response, MAX_HTML_BYTES);
      const parsed = parseTitleFromHtml(html);
      title = parsed.title;
      if (parsed.wasBotInterstitial) {
        interstitialNote = `Website ${domain} returned a bot-protection interstitial page (no public <title> exposed).`;
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }

    return {
      live,
      statusCode,
      title,
      error: !live
        ? `Website ${domain} responded with HTTP ${statusCode}`
        : interstitialNote,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || err.message.includes("aborted"));
    return {
      live: false,
      statusCode: null,
      title: null,
      error: isAbort
        ? `Website check timed out after ${WEBSITE_TIMEOUT_MS / 1000}s for ${domain}`
        : `Website check failed for ${domain}: ${
            err instanceof Error ? err.message : String(err)
          }`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichLeadLive(
  extracted: ExtractedLead
): Promise<EnrichmentResult> {
  const errors: string[] = [];

  const emailDomain = extractEmailDomain(extracted.email);
  const isFreeEmail = isFreeEmailDomain(emailDomain);

  // Determine company domain: explicit company_domain first, otherwise non-free email domain
  let companyDomain = sanitizeDomain(extracted.company_domain);
  if (!companyDomain && emailDomain && !isFreeEmail) {
    companyDomain = emailDomain;
  }
  // Never treat a personal free email provider as a company website
  if (companyDomain && isFreeEmailDomain(companyDomain)) {
    companyDomain = null;
  }

  let domainValid = false;
  let websiteLive = false;
  let websiteStatusCode: number | null = null;
  let websiteTitle: string | null = null;

  const mxTargetDomain = emailDomain || companyDomain;

  const [mxOutcome, webOutcome] = await Promise.all([
    mxTargetDomain ? checkMxRecords(mxTargetDomain) : Promise.resolve(null),
    companyDomain ? checkWebsiteLive(companyDomain) : Promise.resolve(null),
  ]);

  if (mxOutcome) {
    domainValid = mxOutcome.valid;
    if (mxOutcome.error) errors.push(mxOutcome.error);
  } else {
    errors.push("No valid email or company domain available for DNS/MX check.");
  }

  if (webOutcome) {
    websiteLive = webOutcome.live;
    websiteStatusCode = webOutcome.statusCode;
    websiteTitle = webOutcome.title;
    if (webOutcome.error) errors.push(webOutcome.error);
  } else if (!companyDomain) {
    errors.push("No business company domain available for website check.");
  }

  return {
    domain_valid: domainValid,
    is_free_email: isFreeEmail,
    website_live: websiteLive,
    website_status_code: websiteStatusCode,
    website_title: websiteTitle,
    enrichment_errors: errors,
  };
}

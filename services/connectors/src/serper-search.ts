// services/connectors/src/serper-search.ts — Server-Only Serper Search Adapter (Phase B, S2)
// Native fetch, X-API-KEY header (never in URL or logs), query privacy sanitization,
// strict cost/query limits, and TTL caching with real retrieval timestamps.

export const SERPER_API_URL = "https://google.serper.dev/search";
export const DEFAULT_SERPER_MAX_QUERIES = 5;
export const DEFAULT_SERPER_CACHE_TTL_MS = 5 * 60_000;
export const DEFAULT_SERPER_TIMEOUT_MS = 10_000;

export type SerperErrorCode =
  | "SERPER_UNCONFIGURED"
  | "SERPER_COST_LIMIT_EXCEEDED"
  | "SERPER_TIMEOUT"
  | "SERPER_HTTP_ERROR"
  | "SERPER_INVALID_QUERY";

export class SerperSearchError extends Error {
  readonly code: SerperErrorCode;
  readonly httpStatus: number;
  constructor(code: SerperErrorCode, message: string, httpStatus = 502) {
    super(message);
    this.name = "SerperSearchError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface SerperSearchHit {
  title: string;
  link: string;
  snippet: string;
  position: number;
}

export interface SerperSearchResponse {
  provider: "serper";
  sanitized_query: string;
  country: string;
  retrieved_at: string;
  cached: boolean;
  queries_used: number;
  max_queries: number;
  results: SerperSearchHit[];
}

export interface SerperClientOptions {
  apiKey?: string;
  apiUrl?: string;
  fetchFn?: typeof globalThis.fetch;
  maxQueries?: number;
  cacheTtlMs?: number;
  timeoutMs?: number;
}

const SENSITIVE_QUERY_PATTERNS = [
  /\bpayroll\.csv\b/gi,
  /\bsva_[A-Za-z0-9_-]+\b/g,
  /\bsvt_[A-Za-z0-9_-]+\b/g,
  /\bAIza[A-Za-z0-9_-]+\b/g,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  /(?:LKR|Rs\.?|USD|EUR|GBP|ரூ\.?|රු\.?)\s*[0-9][0-9,]*(?:\.\d{1,2})?\s*(?:k|m|million)?/gi,
  /\b(?:internal\s+budget|max\s+budget|budget\s*(?:cap|limit|range)?\s*[:=]?\s*[0-9,.kKmM\s-]*|under\s+[0-9][0-9,]*\s*(?:k|lkr|rs)?|confidential|secret|password|mnemonic)\b/gi,
];

/**
 * Strips potentially confidential internal business terms, private budgets, or credentials
 * from outbound search queries.
 */
export function sanitizeSearchQuery(rawQuery: string): string {
  let cleaned = rawQuery.trim();
  for (const re of SENSITIVE_QUERY_PATTERNS) {
    cleaned = cleaned.replace(re, " ");
  }
  return cleaned.replace(/\s+/g, " ").trim().slice(0, 200);
}

export function isUsableSerperKey(key: string | undefined): key is string {
  if (typeof key !== "string") return false;
  const t = key.trim();
  return t.length >= 16 && !t.startsWith("REPLACE_ME") && !t.startsWith("fake-");
}

function positiveIntFromEnv(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export function createSerperSearchClient(options: SerperClientOptions) {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const apiUrl = options.apiUrl ?? SERPER_API_URL;
  const maxQueries =
    options.maxQueries ?? positiveIntFromEnv(process.env.SERPER_MAX_QUERIES, DEFAULT_SERPER_MAX_QUERIES, 1, 50);
  const cacheTtlMs =
    options.cacheTtlMs ??
    positiveIntFromEnv(process.env.SERPER_CACHE_TTL_MS, DEFAULT_SERPER_CACHE_TTL_MS, 1_000, 3_600_000);
  const timeoutMs =
    options.timeoutMs ?? positiveIntFromEnv(process.env.SERPER_TIMEOUT_MS, DEFAULT_SERPER_TIMEOUT_MS, 500, 30_000);

  let queriesUsed = 0;
  const cache = new Map<string, { expiresAt: number; payload: SerperSearchResponse }>();

  return {
    isConfigured: () => isUsableSerperKey(options.apiKey),
    getQueriesUsed: () => queriesUsed,
    getMaxQueries: () => maxQueries,
    clearCache: () => cache.clear(),
    async search(params: {
      query: string;
      gl?: string;
      num?: number;
      now?: Date;
    }): Promise<SerperSearchResponse> {
      const now = params.now ?? new Date();
      const country = (params.gl ?? "lk").toLowerCase();
      const num = Math.min(10, Math.max(1, params.num ?? 5));
      const sanitized = sanitizeSearchQuery(params.query);

      if (!sanitized) {
        throw new SerperSearchError(
          "SERPER_INVALID_QUERY",
          "Search query is empty after privacy sanitization.",
          400,
        );
      }

      const cacheKey = `${country}:${num}:${sanitized.toLowerCase()}`;
      const hit = cache.get(cacheKey);
      if (hit && hit.expiresAt > now.getTime()) {
        return {
          ...hit.payload,
          cached: true,
          queries_used: queriesUsed,
        };
      }

      if (queriesUsed >= maxQueries) {
        throw new SerperSearchError(
          "SERPER_COST_LIMIT_EXCEEDED",
          `SERPER_COST_LIMIT_EXCEEDED: max ${maxQueries} queries reached.`,
          429,
        );
      }

      if (!isUsableSerperKey(options.apiKey)) {
        throw new SerperSearchError(
          "SERPER_UNCONFIGURED",
          "SERPER_UNCONFIGURED: SERPER_API_KEY is missing or still a placeholder.",
          503,
        );
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let res: Response;
      try {
        res = await fetchFn(apiUrl, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "content-type": "application/json",
            "X-API-KEY": options.apiKey.trim(),
          },
          body: JSON.stringify({ q: sanitized, gl: country, num }),
        });
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        throw new SerperSearchError(
          isAbort ? "SERPER_TIMEOUT" : "SERPER_HTTP_ERROR",
          isAbort
            ? `SERPER_TIMEOUT: Serper API timed out after ${timeoutMs}ms.`
            : `SERPER_HTTP_ERROR: ${err instanceof Error ? err.message : "network error"}`,
          isAbort ? 504 : 502,
        );
      } finally {
        clearTimeout(timer);
      }

      if (!res.ok) {
        throw new SerperSearchError(
          "SERPER_HTTP_ERROR",
          `SERPER_HTTP_ERROR: Serper API returned HTTP ${res.status}`,
          502,
        );
      }

      const data = (await res.json()) as {
        organic?: Array<{ title?: string; link?: string; snippet?: string; position?: number }>;
      };

      queriesUsed += 1;
      const results: SerperSearchHit[] = (data.organic ?? [])
        .filter((item) => typeof item.link === "string" && item.link.startsWith("https://"))
        .slice(0, num)
        .map((item, idx) => ({
          title: typeof item.title === "string" ? item.title.slice(0, 200) : "Untitled",
          link: item.link!,
          snippet: typeof item.snippet === "string" ? item.snippet.slice(0, 400) : "",
          position: typeof item.position === "number" ? item.position : idx + 1,
        }));

      const payload: SerperSearchResponse = {
        provider: "serper",
        sanitized_query: sanitized,
        country,
        retrieved_at: now.toISOString(),
        cached: false,
        queries_used: queriesUsed,
        max_queries: maxQueries,
        results,
      };
      cache.set(cacheKey, { expiresAt: now.getTime() + cacheTtlMs, payload });
      return payload;
    },
  };
}

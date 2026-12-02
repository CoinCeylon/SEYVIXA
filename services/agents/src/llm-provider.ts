// services/agents/src/llm-provider.ts — Gemini API Native Fetch Provider (A1, Phase B)
// Zero third-party SDK dependencies: uses Node 26 native fetch + AbortController.
// API key is sent strictly via the x-goog-api-key header (never in URL query params or logs).

export const DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview";
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_LLM_TIMEOUT_MS = 15_000;

export interface LlmTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface LlmAttachment {
  mimeType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  base64Data: string;
}

export interface LlmGenerateRequest {
  systemPrompt: string;
  userPrompt: string;
  attachments?: LlmAttachment[];
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export type LlmGenerateResult =
  | {
      ok: true;
      text: string;
      model: string;
      provider: "gemini" | "mock";
      usage: LlmTokenUsage;
      latencyMs: number;
    }
  | {
      ok: false;
      code: "PROVIDER_UNAVAILABLE" | "TIMEOUT" | "HTTP_ERROR" | "EMPTY_RESPONSE";
      model: string;
      provider: "gemini" | "mock";
      message: string;
      latencyMs: number;
    };

export interface LlmProvider {
  readonly providerName: "gemini" | "mock";
  readonly model: string;
  generateStructured(request: LlmGenerateRequest): Promise<LlmGenerateResult>;
}

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetchFn?: typeof globalThis.fetch;
}

function isUsableApiKey(key: string | undefined): key is string {
  if (typeof key !== "string") return false;
  const trimmed = key.trim();
  return trimmed.length >= 16 && !trimmed.startsWith("REPLACE_ME") && !trimmed.startsWith("fake-");
}

/**
 * Creates a Gemini REST API provider using Node's native fetch.
 * Fails closed on invalid/missing key, HTTP errors, timeout, or empty candidates.
 */
export function createGeminiProvider(options: GeminiProviderOptions): LlmProvider {
  const model = (options.model?.trim() || DEFAULT_GEMINI_MODEL).replace(/^models\//, "");
  const baseUrl = (options.baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL).replace(/\/$/, "");
  const fetchFn = options.fetchFn ?? globalThis.fetch;

  return {
    providerName: "gemini",
    model,
    async generateStructured(request: LlmGenerateRequest): Promise<LlmGenerateResult> {
      const startedAt = Date.now();
      if (!isUsableApiKey(options.apiKey)) {
        return {
          ok: false,
          code: "PROVIDER_UNAVAILABLE",
          model,
          provider: "gemini",
          message: "GEMINI_API_KEY is missing or still a placeholder.",
          latencyMs: Date.now() - startedAt,
        };
      }

      const timeoutMs = request.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
        const res = await fetchFn(url, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": options.apiKey.trim(),
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: request.systemPrompt }],
            },
            contents: [
              {
                role: "user",
                parts: [
                  { text: request.userPrompt },
                  ...(request.attachments ?? []).map((att) => ({
                    inlineData: {
                      mimeType: att.mimeType,
                      data: att.base64Data,
                    },
                  })),
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
              maxOutputTokens: request.maxOutputTokens ?? 1024,
            },
          }),
        });

        const latencyMs = Date.now() - startedAt;
        if (!res.ok) {
          return {
            ok: false,
            code: "HTTP_ERROR",
            model,
            provider: "gemini",
            message: `Gemini API returned HTTP ${res.status}`,
            latencyMs,
          };
        }

        const body = (await res.json().catch(() => null)) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        } | null;

        const text = body?.candidates?.[0]?.content?.parts
          ?.map((p) => (typeof p.text === "string" ? p.text : ""))
          .join("")
          .trim();

        if (!text) {
          return {
            ok: false,
            code: "EMPTY_RESPONSE",
            model,
            provider: "gemini",
            message: "Gemini API returned no candidate text.",
            latencyMs,
          };
        }

        const inputTokens = body?.usageMetadata?.promptTokenCount ?? 0;
        const outputTokens = body?.usageMetadata?.candidatesTokenCount ?? 0;
        const totalTokens = body?.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens;

        return {
          ok: true,
          text,
          model,
          provider: "gemini",
          usage: { inputTokens, outputTokens, totalTokens },
          latencyMs,
        };
      } catch (err) {
        const latencyMs = Date.now() - startedAt;
        const isAbort = err instanceof Error && err.name === "AbortError";
        return {
          ok: false,
          code: isAbort ? "TIMEOUT" : "PROVIDER_UNAVAILABLE",
          model,
          provider: "gemini",
          message: isAbort
            ? `Gemini API request timed out after ${timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : "Gemini API request failed",
          latencyMs,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Loads a live Gemini provider from environment variables when GEMINI_API_KEY is configured.
 * Returns null when unconfigured so callers never pretend a fallback is live AI.
 */
export function loadGeminiProviderFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetchFn?: typeof globalThis.fetch
): LlmProvider | null {
  if (!isUsableApiKey(env.GEMINI_API_KEY)) {
    return null;
  }
  return createGeminiProvider({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    baseUrl: env.GEMINI_API_BASE_URL,
    fetchFn,
  });
}

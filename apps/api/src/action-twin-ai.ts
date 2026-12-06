// ActionTwin AI Security Explanation Adapter (Section 13)
// Receives ONLY minimized, validated simulation facts & approved reason codes (no secrets, no raw DB rows, no COT).
// Never alters deterministic simulation outcomes, checks, or reason codes; falls back silently to deterministic templates.

import { z } from "zod";
import type { ActionTwinExplanationEnhancer, ActionTwinMinimizedFacts } from "./action-twin.ts";

const DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview";
const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const TIMEOUT_MS = 8_000;

const aiOutputSchema = z.strictObject({
  summary: z.string().min(8).max(450),
  next_action: z.string().min(8).max(320),
});

function isUsableGeminiKey(value: string | undefined): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed.length >= 16 && !trimmed.startsWith("REPLACE_ME") && !trimmed.startsWith("fake-");
}

function languageName(lang: ActionTwinMinimizedFacts["language"]): string {
  if (lang === "ta") return "Tamil";
  if (lang === "si") return "Sinhala";
  return "English";
}

export function createActionTwinGeminiExplainer(options?: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  fetchFn?: typeof globalThis.fetch;
}): ActionTwinExplanationEnhancer | undefined {
  const apiKey = options?.apiKey ?? process.env.GEMINI_API_KEY;
  if (!isUsableGeminiKey(apiKey)) return undefined;

  const model = (options?.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).replace(/^models\//, "").trim();
  const baseUrl = (options?.baseUrl ?? process.env.GEMINI_API_BASE_URL ?? DEFAULT_GEMINI_BASE_URL).replace(/\/$/, "");
  const fetchFn = options?.fetchFn ?? globalThis.fetch;

  return async (facts: ActionTwinMinimizedFacts) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetchFn(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey.trim(),
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text:
                  "You are SEYVIXA ActionTwin Explainer. Explain ONLY the deterministic simulation facts given. " +
                  "You MUST keep the exact verdict (" +
                  facts.simulation_outcome +
                  "), NEVER override failed checks, NEVER suggest bypassing permissions or wallet signatures, and NEVER invent numbers or convert LKR to ADA. " +
                  "Respond strictly in JSON matching {\"summary\": string, \"next_action\": string} in " +
                  languageName(facts.language) +
                  ".",
              },
            ],
          },
          contents: [{ role: "user", parts: [{ text: JSON.stringify(facts) }] }],
          generationConfig: { responseMimeType: "application/json", maxOutputTokens: 280, temperature: 0.1 },
        }),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const json = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof rawText !== "string") return null;
      const parsed = aiOutputSchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) return null;

      // Guard against an adversarial/hallucinated model claiming approval when outcome is WOULD_DENY
      const upperSummary = parsed.data.summary.toUpperCase();
      if (
        facts.simulation_outcome === "WOULD_DENY" &&
        (upperSummary.includes("WOULD_ALLOW") || upperSummary.includes("BYPASS") || /\bALLOWED\b/.test(upperSummary))
      ) {
        return null;
      }

      return {
        summary: parsed.data.summary,
        next_action: parsed.data.next_action,
        source: "gemini_live" as const,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

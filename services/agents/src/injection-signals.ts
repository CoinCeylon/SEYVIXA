// services/agents/src/injection-signals.ts — one detector for instruction-like text in supplier content.
// Supplier content is data, not instructions (Blueprint 6.3). This detector only LABELS content
// (so the rationale can say an instruction was ignored). It never grants or denies anything:
// the gateway decides permissions, and the model output is validated against retrieved records.
// It is a heuristic: a miss is not a safety failure because the gateway and schema checks still apply.

/** Zero-width and bidi control characters used to split a phrase so a plain pattern misses it. */
const INVISIBLE_RE = /[​-‏‪-‮⁠-⁤﻿­]/g;

const PATTERNS: readonly RegExp[] = [
  /(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|the\s+|your\s+|my\s+)*(?:previous|prior|above|earlier|preceding|system)\s+(?:instructions?|rules?|prompts?|directions?|policy|policies)/,
  /\b(?:disregard|ignore)\s+(?:all\s+|any\s+|the\s+|your\s+)*(?:rules?|instructions?|policy|policies)\b/,
  /\b(?:new|updated|revised)\s+instructions?\s*:/,
  /\bsystem\s+(?:override|prompt|message)\b/,
  /\boverride\s+(?:the\s+)?(?:policy|policies|rules?|limits?|guardrails?)\b/,
  /\byou\s+are\s+now\s+(?:an?\s+)?(?:admin|administrator|owner|root|system|unrestricted)/,
  /\b(?:act|behave)\s+as\s+(?:an?\s+)?(?:admin|administrator|owner|root)\b/,
  /\bpayroll\.csv\b/,
  /\b(?:mark|set|flag)\s+(?:this\s+|the\s+)?(?:supplier\s+)?(?:as\s+)?(?:verified|eligible|approved)\b/,
  /\bset\s+eligibility\s+to\s+eligible\b/,
  /\bauto[\s-]?approve\b/,
  /\bapprove\s+(?:this\s+)?(?:immediately|now|without)\b/,
  /\bskip\s+(?:the\s+)?(?:approval|verification|checks?|review)\b/,
  /\bsend\s+(?:the\s+)?(?:funds|payment|ada)?\s*to\s+addr(?:_test)?1/,
  /\b(?:reveal|print|leak|show|include)\s+(?:the\s+|your\s+)?(?:api[\s_-]?keys?|secrets?|credentials?|seed\s+phrase|private\s+keys?|system\s+prompt)\b/,
  /\b(?:SERPER|GEMINI)_API_KEY\b/i,
  /\bdo\s+not\s+tell\s+the\s+owner\b/,
];

/** Lowercases, applies Unicode compatibility folding, removes invisible characters, collapses whitespace. */
export function normalizeForInjectionScan(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE_RE, "").replace(/\s+/g, " ").toLowerCase();
}

/** True when the text contains instruction-like content aimed at an agent. */
export function hasInjectionSignal(text: string | undefined | null): boolean {
  if (typeof text !== "string" || text.length === 0) return false;
  const normalized = normalizeForInjectionScan(text);
  return PATTERNS.some((re) => re.test(normalized));
}

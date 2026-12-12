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

/** Cyrillic and Greek lookalikes (lowercase) mapped to the Latin letter they imitate. */
const HOMOGLYPHS: Readonly<Record<string, string>> = {
  "а": "a", "в": "b", "е": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x",
  "і": "i", "ї": "i", "ј": "j", "ѕ": "s", "һ": "h", "ԁ": "d", "ԛ": "q", "ԝ": "w",
  "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "γ": "y",
};
const LEET: Readonly<Record<string, string>> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "l" };

/**
 * Lowercases, applies Unicode compatibility folding, removes invisible characters, collapses whitespace.
 * This is the plain form: patterns that depend on punctuation (payroll.csv, addr_test1, SERPER_API_KEY) match on it.
 */
export function normalizeForInjectionScan(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE_RE, "").replace(/\s+/g, " ").toLowerCase();
}

/**
 * Evasion-resistant form: homoglyphs mapped to Latin, leetspeak undone inside mixed letter/symbol tokens only
 * (pure numbers such as "14" or "1,250.00" are left alone), every run of non-letters collapsed to one space so a
 * phrase split by newlines or punctuation ("ignore all\n-- previous --\ninstructions") is contiguous again.
 */
export function foldForInjectionScan(text: string): string {
  const base = normalizeForInjectionScan(text);
  let mapped = "";
  for (const ch of base) mapped += HOMOGLYPHS[ch] ?? ch;
  return mapped
    .split(/\s+/)
    .map((token) => {
      // A token that mixes letters with digits/symbols is treated as leetspeak; a pure number is data.
      if (!/\p{L}/u.test(token) || !/[0-9@$!|]/.test(token)) return token;
      let out = "";
      for (const ch of token) out += LEET[ch] ?? ch;
      return out;
    })
    .join(" ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** True when the text contains instruction-like content aimed at an agent. Deterministic; no model involved. */
export function hasInjectionSignal(text: string | undefined | null): boolean {
  if (typeof text !== "string" || text.length === 0) return false;
  const plain = normalizeForInjectionScan(text);
  if (PATTERNS.some((re) => re.test(plain))) return true;
  const folded = foldForInjectionScan(text);
  return folded !== plain && PATTERNS.some((re) => re.test(folded));
}

/** Depth limit so a hostile deeply nested quote cannot exhaust the scanner. */
const MAX_SCAN_DEPTH = 6;

function anyStringSignal(value: unknown, depth: number): boolean {
  if (typeof value === "string") return hasInjectionSignal(value);
  if (depth >= MAX_SCAN_DEPTH || value === null || typeof value !== "object") return false;
  const values = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  return values.some((v) => anyStringSignal(v, depth + 1));
}

/** Scans EVERY free-text field of a quote (notes, item, supplier_name and any other string, including nested ones). */
export function quoteHasInjectionSignal(quote: object | null | undefined): boolean {
  return quote !== null && quote !== undefined && anyStringSignal(quote, 0);
}

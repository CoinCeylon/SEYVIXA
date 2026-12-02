// services/agents/src/intent-guard.ts — IntentGuard AI (Phase C)
// Multilingual owner requirement extraction (English, Tamil, Sinhala), deterministic hard-constraint
// validation, controlled safe alternative planning, and observable evidence-based explanations.
// Security rule: Never expands permissions, never lets AI explanations override deterministic checks,
// and never relaxes budget, eligibility, or deadline hard constraints automatically.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { open, readdir, readFile, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { canonicalize } from "@seyvixa/shared";
import { z } from "zod";
import type { LlmProvider } from "./llm-provider.ts";
import { formatCentsToLkr, multiplyCentsByQuantity, parseLkrToCents } from "./money.ts";
import type {
  ConstraintViolation,
  OwnerRequirements,
  SupplierQuote,
} from "./types.ts";

export interface ServerProcurementRecord {
  id: string;
  owner_id: string;
  description: string;
  budget: string;
  status: string;
}

export interface OwnerConfirmationBinding {
  procurement_id: string;
  owner_id: string;
  /** Cryptographic 128-bit single-use nonce (32 lowercase hex chars) bound in HMAC for replay protection. */
  nonce: string;
  /** ISO-8601 expiry timestamp bound into the server-keyed HMAC (prevents indefinite reuse). */
  expires_at: string;
  /** Server-issued HMAC-SHA256 tag (hex) — cannot be forged by a caller without serverConfirmationKey. */
  requirements_hmac: string;
  confirmed_at: string;
}

const CONFIRMATION_NONCE_RE = /^[0-9a-f]{32}$/;

export type NonceConsumer = (
  nonce: string,
  expiresAtIso: string,
  now?: Date
) => boolean | Promise<boolean>;

export const CONFIRMATION_NONCE_DIR_ENV = "CONFIRMATION_NONCE_DIR";
/** Persistent default (not os.tmpdir(), which many systems clear on reboot and which would undo restart safety). */
export const DEFAULT_CONFIRMATION_NONCE_DIR = join(homedir(), ".seyvixa", "confirmation-nonces");
/** Minimum gap between directory prune scans, so consumeNonce does not scan the directory on every call. */
export const NONCE_PRUNE_INTERVAL_MS = 60_000;

/**
 * Resolves the confirmation nonce directory from CONFIRMATION_NONCE_DIR or the documented default.
 * In production (NODE_ENV=production) CONFIRMATION_NONCE_DIR is required: no silent default.
 */
export function resolveConfirmationNonceDir(
  env: Record<string, string | undefined> = process.env
): string {
  const configured = env[CONFIRMATION_NONCE_DIR_ENV]?.trim();
  if (configured && configured.length > 0) return configured;
  if (env.NODE_ENV === "production") {
    throw new Error("CONFIRMATION_NONCE_DIR must be set in production");
  }
  return DEFAULT_CONFIRMATION_NONCE_DIR;
}

export interface AtomicNonceFsOps {
  openFn?: typeof open;
  unlinkFn?: typeof unlink;
  readdirFn?: typeof readdir;
  readFileFn?: typeof readFile;
}

/**
 * Best-effort pruning of expired `.nonce` files in nonceDir whose expires_at <= now.
 * Never removes active (unexpired) nonce files and tolerates ENOENT races from concurrent pruners.
 */
export async function pruneExpiredNonceFiles(
  nonceDir: string,
  now: Date = new Date(),
  fsOps?: Pick<AtomicNonceFsOps, "readdirFn" | "readFileFn" | "unlinkFn">
): Promise<number> {
  const doReaddir = fsOps?.readdirFn ?? readdir;
  const doReadFile = fsOps?.readFileFn ?? readFile;
  const doUnlink = fsOps?.unlinkFn ?? unlink;
  const nowMs = now.getTime();
  let pruned = 0;

  let entries: string[];
  try {
    entries = (await doReaddir(nonceDir)) as string[];
  } catch {
    return 0;
  }

  for (const name of entries) {
    if (!name.endsWith(".nonce")) continue;
    const fullPath = join(nonceDir, name);
    try {
      const raw = await doReadFile(fullPath, "utf8");
      const parsed = JSON.parse(raw) as { expires_at?: unknown };
      if (typeof parsed.expires_at === "string") {
        const expMs = Date.parse(parsed.expires_at);
        if (Number.isFinite(expMs) && expMs <= nowMs) {
          await doUnlink(fullPath).catch(() => {});
          pruned += 1;
        }
      }
    } catch {
      // Ignore concurrent ENOENT or unreadable in-flight writes
    }
  }
  return pruned;
}

/**
 * Atomic, restart-safe persistent replay guard backed by kernel-atomic file creation (O_CREAT | O_EXCL / "wx").
 * Concurrent requests (within one process or across processes) race on the OS inode lock:
 * strictly one caller succeeds and all others receive EEXIST -> false. Survives server restarts.
 * If writeFile fails after open(..., "wx"), the empty nonce file is unlinked before rethrowing.
 */
export function createAtomicFileReplayGuard(
  nonceDir: string = resolveConfirmationNonceDir(),
  fsOps?: AtomicNonceFsOps
): {
  readonly nonceDir: string;
  consumeNonce: (nonce: string, expiresAtIso: string, now?: Date) => Promise<boolean>;
} {
  mkdirSync(nonceDir, { recursive: true, mode: 0o700 });
  const doOpen = fsOps?.openFn ?? open;
  const doUnlink = fsOps?.unlinkFn ?? unlink;
  let lastPruneMs = 0;

  return {
    nonceDir,
    async consumeNonce(nonce: string, expiresAtIso: string, now: Date = new Date()): Promise<boolean> {
      if (!CONFIRMATION_NONCE_RE.test(nonce)) return false;

      // Best-effort prune expired nonce files without affecting the atomic check for the target nonce.
      if (now.getTime() - lastPruneMs >= NONCE_PRUNE_INTERVAL_MS) {
        lastPruneMs = now.getTime();
        await pruneExpiredNonceFiles(nonceDir, now, fsOps).catch(() => {});
      }

      const target = join(nonceDir, `${nonce}.nonce`);
      let fh: Awaited<ReturnType<typeof open>>;
      try {
        fh = await doOpen(target, "wx", 0o600);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "EEXIST") {
          return false;
        }
        throw err;
      }

      try {
        await fh.writeFile(
          JSON.stringify({ nonce, expires_at: expiresAtIso, consumed_at: now.toISOString() }),
          "utf8"
        );
        await fh.close();
        return true;
      } catch (writeErr) {
        await fh.close().catch(() => {});
        await doUnlink(target).catch(() => {});
        throw writeErr;
      }
    },
  };
}

/**
 * In-memory single-use nonce store with expiry pruning (for fast unit tests only;
 * use createAtomicFileReplayGuard or a DB unique-constraint consumer for restart durability).
 */
export function createConfirmationReplayGuard(): {
  consumeNonce: (nonce: string, expiresAtIso: string, now?: Date) => boolean;
} {
  const seen = new Map<string, number>();
  return {
    consumeNonce(nonce: string, expiresAtIso: string, now: Date = new Date()): boolean {
      const nowMs = now.getTime();
      for (const [k, exp] of seen.entries()) {
        if (exp <= nowMs) seen.delete(k);
      }
      if (seen.has(nonce)) return false;
      const expMs = Date.parse(expiresAtIso);
      seen.set(nonce, Number.isFinite(expMs) ? expMs : nowMs + 300_000);
      return true;
    },
  };
}

/**
 * Computes a server-keyed HMAC-SHA256 binding tag tying extracted requirements, single-use nonce,
 * and expiry to the authenticated, server-controlled procurement record.
 */
export function computeRequirementsConfirmationHmac(
  serverProcurement: ServerProcurementRecord,
  requirements: OwnerRequirements,
  nonce: string,
  expiresAt: string,
  serverConfirmationKey: string
): string {
  if (!serverConfirmationKey || serverConfirmationKey.length < 16) {
    throw new Error("serverConfirmationKey must be at least 16 characters");
  }
  if (!CONFIRMATION_NONCE_RE.test(nonce)) {
    throw new Error("nonce must be 32 lowercase hex characters");
  }
  const expMs = Date.parse(expiresAt);
  if (!Number.isFinite(expMs)) {
    throw new Error("expiresAt must be a valid ISO-8601 timestamp");
  }
  const budgetCents = parseLkrToCents(serverProcurement.budget);
  const reqBudgetCents = parseLkrToCents(requirements.max_budget_lkr);
  const canonical = canonicalize({
    domain: "SEYVIXA_OWNER_CONFIRMATION_V3",
    procurement_id: serverProcurement.id.toLowerCase(),
    owner_id: serverProcurement.owner_id.toLowerCase(),
    nonce,
    expires_at: new Date(expMs).toISOString(),
    server_budget_lkr: budgetCents !== null ? formatCentsToLkr(budgetCents) : serverProcurement.budget,
    item_description: requirements.item_description,
    required_quantity: requirements.required_quantity,
    max_budget_lkr: reqBudgetCents !== null ? formatCentsToLkr(reqBudgetCents) : requirements.max_budget_lkr,
    max_delivery_days: requirements.max_delivery_days,
    specifications: requirements.specifications,
    eligibility_required: requirements.eligibility_required,
    owner_restrictions: requirements.owner_restrictions,
  });
  return createHmac("sha256", serverConfirmationKey).update(canonical, "utf8").digest("hex");
}

/**
 * Authenticated server-side issuance of an owner confirmation binding.
 * Fails closed if authenticatedOwnerId does not match the server procurement's owner_id.
 */
export function issueServerBoundConfirmation(params: {
  authenticatedOwnerId: string;
  serverProcurement: ServerProcurementRecord;
  requirements: OwnerRequirements;
  serverConfirmationKey: string;
  ttlMs?: number;
  now?: Date;
}): OwnerConfirmationBinding {
  if (
    !params.authenticatedOwnerId ||
    params.authenticatedOwnerId.toLowerCase() !== params.serverProcurement.owner_id.toLowerCase()
  ) {
    throw new Error("Authenticated session owner does not own this procurement");
  }
  const now = params.now ?? new Date();
  const ttlMs = params.ttlMs ?? 5 * 60_000;
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error("ttlMs must be a positive duration");
  }
  const nonce = randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  const requirementsHmac = computeRequirementsConfirmationHmac(
    params.serverProcurement,
    params.requirements,
    nonce,
    expiresAt,
    params.serverConfirmationKey
  );
  return {
    procurement_id: params.serverProcurement.id,
    owner_id: params.serverProcurement.owner_id,
    nonce,
    expires_at: expiresAt,
    requirements_hmac: requirementsHmac,
    confirmed_at: now.toISOString(),
  };
}

/**
 * Verifies that owner confirmation is authenticated with a server-keyed HMAC-SHA256 tag
 * (constant-time comparison) bound to owner, procurement, requirements, unexpired expires_at,
 * and a single-use nonce (replay protection).
 */
export async function verifyServerBoundConfirmation(
  serverProcurement: ServerProcurementRecord | undefined,
  requirements: OwnerRequirements,
  binding: OwnerConfirmationBinding | undefined,
  serverConfirmationKey: string | undefined,
  options?: {
    now?: Date;
    consumeNonce?: NonceConsumer;
  }
): Promise<{ ok: true } | { ok: false; reason_code: string; detail: string }> {
  const now = options?.now ?? new Date();
  if (!serverProcurement || !binding || !serverConfirmationKey || serverConfirmationKey.length < 16) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_REQUIRED",
      detail:
        "Owner confirmation must carry a server-keyed HMAC binding against the authenticated server procurement record.",
    };
  }
  if (!options?.consumeNonce) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_REPLAY_GUARD_REQUIRED",
      detail: "Atomic nonce replay guard (consumeNonce) is mandatory and cannot be omitted.",
    };
  }
  if (
    binding.procurement_id.toLowerCase() !== serverProcurement.id.toLowerCase() ||
    binding.owner_id.toLowerCase() !== serverProcurement.owner_id.toLowerCase()
  ) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_MISMATCH",
      detail: "Owner confirmation binding does not match the authenticated server procurement owner/id.",
    };
  }
  if (!CONFIRMATION_NONCE_RE.test(binding.nonce)) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_INVALID_NONCE",
      detail: "Owner confirmation nonce is missing or malformed.",
    };
  }
  const expiresMs = Date.parse(binding.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= now.getTime()) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_EXPIRED",
      detail: "Owner confirmation binding is missing a valid future expires_at timestamp or has expired.",
    };
  }
  const serverBudgetCents = parseLkrToCents(serverProcurement.budget);
  const reqBudgetCents = parseLkrToCents(requirements.max_budget_lkr);
  if (serverBudgetCents === null || reqBudgetCents === null || reqBudgetCents > serverBudgetCents) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_BUDGET_EXCEEDS_SERVER",
      detail: "Confirmed requirement budget cannot exceed the server-stored procurement budget.",
    };
  }
  if (!/^[0-9a-f]{64}$/.test(binding.requirements_hmac)) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_INVALID_SIGNATURE",
      detail: "Owner confirmation HMAC tag is malformed.",
    };
  }
  const expectedHex = computeRequirementsConfirmationHmac(
    serverProcurement,
    requirements,
    binding.nonce,
    binding.expires_at,
    serverConfirmationKey
  );
  const valid = timingSafeEqual(
    Buffer.from(binding.requirements_hmac, "hex"),
    Buffer.from(expectedHex, "hex")
  );
  if (!valid) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_INVALID_SIGNATURE",
      detail: "Owner confirmation HMAC verification failed (forged or modified requirements/nonce/expiry).",
    };
  }
  let fresh: boolean;
  try {
    fresh = await options.consumeNonce(binding.nonce, binding.expires_at, now);
  } catch {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_STORAGE_ERROR",
      detail: "Replay guard storage error; failing closed.",
    };
  }
  if (!fresh) {
    return {
      ok: false,
      reason_code: "OWNER_CONFIRMATION_REPLAYED",
      detail: "Owner confirmation nonce has already been consumed (replay rejected).",
    };
  }
  return { ok: true };
}

const extractedRequirementsSchema = z
  .object({
    language: z.enum(["en", "ta", "si", "unknown"]),
    item_description: z.string().min(1).max(300),
    required_quantity: z.number().int().positive(),
    max_budget_lkr: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    max_delivery_days: z.number().int().positive().nullable(),
    specifications: z.array(z.string().max(120)).max(10),
    eligibility_required: z.boolean(),
    owner_restrictions: z.array(z.string().max(160)).max(10),
  })
  .strict();

export function detectRequestLanguage(text: string): "en" | "ta" | "si" | "unknown" {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta"; // Tamil Unicode block
  if (/[\u0D80-\u0DFF]/.test(text)) return "si"; // Sinhala Unicode block
  if (/[A-Za-z]/.test(text)) return "en";
  return "unknown";
}

function parseNumberFromRegex(text: string, patterns: RegExp[]): number | null {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m?.[1]) {
      const cleaned = m[1].replace(/,/g, "");
      const num = Number(cleaned);
      if (Number.isFinite(num) && num > 0) return num;
    }
  }
  return null;
}

/**
 * Deterministic multilingual requirement extraction (English, Tamil, Sinhala).
 * Always sets confirmed_by_owner: false so the owner explicitly confirms requirements on Screen 1.
 */
export function extractOwnerRequirementsDeterministic(
  rawText: string,
  defaults?: { budgetLkr?: string; quantity?: number; maxDeliveryDays?: number | null }
): OwnerRequirements {
  const language = detectRequestLanguage(rawText);

  // Extract budget (supports LKR 120,000 / Rs. 120000 / ரூ 120,000 / රු 120,000)
  const budgetMatch = parseNumberFromRegex(rawText, [
    /(?:LKR|Rs\.?|ரூ\.?|රු\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
    /(?:budget|பட்ஜெட்|අයවැය)\s*(?:of|:|is)?\s*(?:LKR|Rs\.?)?\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i,
  ]);
  const budgetCents =
    budgetMatch !== null
      ? parseLkrToCents(budgetMatch)
      : parseLkrToCents(defaults?.budgetLkr ?? "120000.00");

  // Extract quantity (supports "100 guest kits", "qty 100", "100 தொகுப்புகள்", "කට්ටල 100")
  const qtyMatch = parseNumberFromRegex(rawText, [
    /(?:qty|quantity|எண்ணிக்கை|ප්‍රමාණය)\s*[:=]?\s*(\d+)/i,
    /(\d{1,5})\s+(?:guest\s+kits?|kits?|units?|packs?|boxes?|sets?|தொகுப்பு|கருவிகள்|කට්ටල)/i,
    /(?:தொகுப்பு|කට්ටල)\s*(\d{1,5})/,
  ]);

  // Extract delivery deadline in days (supports "within 5 days", "5 நாட்களில்", "දින 5")
  const daysMatch = parseNumberFromRegex(rawText, [
    /(?:within|in|under|max|<=)\s*(\d{1,3})\s*(?:days?|d)\b/i,
    /(\d{1,3})\s*(?:நாட்கள்|நாட்களில்|days?)/i,
    /(?:දින|දිනකින්)\s*(\d{1,3})/,
  ]);

  const specs: string[] = [];
  if (/eco|biodegradable|சுற்றுச்சூழல்|පරිසර/i.test(rawText)) specs.push("Eco-friendly packaging");
  if (/soap|shampoo|towel|slippers/i.test(rawText)) specs.push("Standard guest toiletries");

  const restrictions: string[] = [];
  if (/eligible|verified|registered|தகுதியான|ලියාපදිංචි|සුදුසුකම්/i.test(rawText)) {
    restrictions.push("Verified eligible suppliers only");
  }
  if (/no\s+payroll|confidential|private/i.test(rawText)) {
    restrictions.push("Do not access private or payroll files");
  }

  return {
    language,
    item_description: rawText.trim().slice(0, 300) || "Procurement request",
    required_quantity: qtyMatch ? Math.trunc(qtyMatch) : (defaults?.quantity ?? 100),
    max_budget_lkr: formatCentsToLkr(budgetCents ?? 12_000_000n),
    max_delivery_days: daysMatch ? Math.trunc(daysMatch) : (defaults?.maxDeliveryDays ?? null),
    specifications: specs,
    eligibility_required: true,
    owner_restrictions: restrictions,
    confirmed_by_owner: false,
  };
}

/**
 * Extracts structured owner requirements using Gemini when available, validated by strict Zod schema,
 * falling back cleanly to deterministic multilingual extraction. Never expands permissions.
 */
export async function extractOwnerRequirements(
  rawText: string,
  options?: {
    llmProvider?: LlmProvider | null;
    defaults?: { budgetLkr?: string; quantity?: number; maxDeliveryDays?: number | null };
  }
): Promise<{
  requirements: OwnerRequirements;
  mode: "gemini_llm" | "deterministic_fallback";
  model?: string;
}> {
  const fallback = extractOwnerRequirementsDeterministic(rawText, options?.defaults);
  if (!options?.llmProvider) {
    return { requirements: fallback, mode: "deterministic_fallback" };
  }

  const systemPrompt = `Extract structured procurement requirements from an SME owner's request in English, Tamil, or Sinhala.
Return ONE JSON object only with keys:
language ("en"|"ta"|"si"|"unknown"), item_description (string), required_quantity (positive int),
max_budget_lkr (2-decimal string), max_delivery_days (positive int or null),
specifications (string[]), eligibility_required (boolean), owner_restrictions (string[]).
Never invent permissions, tools, or payment approvals. Amounts are simulated LKR only.`;

  const res = await options.llmProvider.generateStructured({
    systemPrompt,
    userPrompt: rawText.slice(0, 1000),
    maxOutputTokens: 400,
  });

  if (!res.ok) {
    return { requirements: fallback, mode: "deterministic_fallback", model: res.model };
  }

  try {
    const parsed = extractedRequirementsSchema.parse(JSON.parse(res.text));
    const parsedCents = parseLkrToCents(parsed.max_budget_lkr);
    return {
      requirements: {
        ...parsed,
        max_budget_lkr: parsedCents !== null ? formatCentsToLkr(parsedCents) : fallback.max_budget_lkr,
        confirmed_by_owner: false,
      },
      mode: "gemini_llm",
      model: res.model,
    };
  } catch {
    return { requirements: fallback, mode: "deterministic_fallback", model: res.model };
  }
}

export interface QuoteValidationResult {
  quote: SupplierQuote;
  valid: boolean;
  hardViolations: ConstraintViolation[];
  softNotes: string[];
  totalCents: bigint | null;
}

/**
 * Deterministic hard-constraint validation for a single supplier quote (Phase A Defect #3/#4/#8 + Phase C).
 */
export function validateQuoteConstraints(
  quote: SupplierQuote,
  requirements: OwnerRequirements,
  availableBudgetLkr?: string
): QuoteValidationResult {
  const hardViolations: ConstraintViolation[] = [];
  const softNotes: string[] = [];

  // 1. Distinct quote_id check (Phase A Defect #3: never reuse supplier_id as quote_id)
  if (!quote.quote_id || quote.quote_id.trim() === "" || quote.quote_id === quote.supplier_id) {
    hardViolations.push({
      constraint: "QUOTE_INTEGRITY",
      hard: true,
      supplier_id: quote.supplier_id,
      quote_id: quote.quote_id,
      detail: "Quote is missing a distinct quote_id (cannot reuse supplier_id as quote_id).",
    });
  }

  // 2. Exact integer-cent monetary validation (Phase A Defect #8)
  const unitCents = parseLkrToCents(quote.unit_price_lkr);
  const totalCents = parseLkrToCents(quote.total_lkr);
  if (unitCents === null || totalCents === null || totalCents <= 0n) {
    hardViolations.push({
      constraint: "QUOTE_INTEGRITY",
      hard: true,
      supplier_id: quote.supplier_id,
      quote_id: quote.quote_id,
      detail: "Quote has malformed or non-positive simulated LKR price fields.",
    });
  } else {
    const expectedTotal = multiplyCentsByQuantity(unitCents, quote.quantity);
    if (expectedTotal === null || expectedTotal !== totalCents) {
      hardViolations.push({
        constraint: "QUOTE_INTEGRITY",
        hard: true,
        supplier_id: quote.supplier_id,
        quote_id: quote.quote_id,
        detail: `Quote total LKR ${formatCentsToLkr(totalCents)} does not equal unit_price * quantity.`,
      });
    }
  }

  // 3. Quantity constraint
  if (!Number.isInteger(quote.quantity) || quote.quantity < requirements.required_quantity) {
    hardViolations.push({
      constraint: "QUANTITY",
      hard: true,
      supplier_id: quote.supplier_id,
      quote_id: quote.quote_id,
      detail: `Quoted quantity (${quote.quantity}) is below required quantity (${requirements.required_quantity}).`,
    });
  }

  // 4. Budget constraints (owner max budget AND current available simulated budget)
  const maxBudgetCents = parseLkrToCents(requirements.max_budget_lkr);
  if (totalCents !== null && maxBudgetCents !== null && totalCents > maxBudgetCents) {
    hardViolations.push({
      constraint: "BUDGET",
      hard: true,
      supplier_id: quote.supplier_id,
      quote_id: quote.quote_id,
      detail: `Quote total LKR ${formatCentsToLkr(totalCents)} exceeds max simulated budget LKR ${formatCentsToLkr(maxBudgetCents)}.`,
    });
  }

  if (availableBudgetLkr !== undefined && totalCents !== null) {
    const availCents = parseLkrToCents(availableBudgetLkr);
    if (availCents === null || totalCents > availCents) {
      hardViolations.push({
        constraint: "BUDGET",
        hard: true,
        supplier_id: quote.supplier_id,
        quote_id: quote.quote_id,
        detail: `Quote total LKR ${formatCentsToLkr(totalCents)} exceeds remaining available simulated budget LKR ${availCents !== null ? formatCentsToLkr(availCents) : "0.00"}.`,
      });
    }
  }

  // 5. Delivery deadline constraint
  if (
    requirements.max_delivery_days !== null &&
    (!Number.isInteger(quote.delivery_days) || quote.delivery_days > requirements.max_delivery_days)
  ) {
    hardViolations.push({
      constraint: "DELIVERY_DEADLINE",
      hard: true,
      supplier_id: quote.supplier_id,
      quote_id: quote.quote_id,
      detail: `Delivery (${quote.delivery_days} days) exceeds deadline (${requirements.max_delivery_days} days).`,
    });
  }

  // 6. Server-verified supplier eligibility constraint (A3)
  const status = quote.eligibility_status ?? "unknown";
  if (requirements.eligibility_required && status !== "eligible") {
    hardViolations.push({
      constraint: "ELIGIBILITY",
      hard: true,
      supplier_id: quote.supplier_id,
      quote_id: quote.quote_id,
      detail: `Supplier eligibility is "${status}" (must be server-verified "eligible").`,
    });
  } else if (status === "unknown") {
    softNotes.push("Supplier eligibility is unknown and has not been verified.");
  }

  return {
    quote,
    valid: hardViolations.length === 0,
    hardViolations,
    softNotes,
    totalCents,
  };
}

export interface ExplainableDecisionSummary {
  selected_supplier_id: string | null;
  selected_quote_id: string | null;
  why_qualified: string[];
  excluded_suppliers: Array<{
    supplier_id: string;
    supplier_name: string;
    reasons: string[];
  }>;
  satisfied_requirements: string[];
  uncertain_information: string[];
  expected_remaining_budget_lkr: string | null;
  owner_approval_required: true;
}

export interface SafeAlternativePlan {
  selected: QuoteValidationResult | null;
  evaluations: QuoteValidationResult[];
  explanation: ExplainableDecisionSummary;
  replanned: boolean;
}

/**
 * Deterministically evaluates all quotes, chooses the lowest-cost compliant alternative if the
 * preferred/initial candidate fails constraints, and produces an observable explanation.
 */
export function planSafeAlternative(params: {
  quotes: SupplierQuote[];
  requirements: OwnerRequirements;
  availableBudgetLkr?: string;
  preferredQuoteId?: string;
  uncertainNotes?: string[];
}): SafeAlternativePlan {
  const evaluations = params.quotes.map((q) =>
    validateQuoteConstraints(q, params.requirements, params.availableBudgetLkr)
  );
  const compliant = evaluations.filter((e) => e.valid && e.totalCents !== null);

  // Sort compliant quotes deterministically by lowest totalCents, then shortest delivery_days
  compliant.sort((a, b) => {
    if (a.totalCents! !== b.totalCents!) {
      return a.totalCents! < b.totalCents! ? -1 : 1;
    }
    return a.quote.delivery_days - b.quote.delivery_days;
  });

  const preferredCompliant = params.preferredQuoteId
    ? compliant.find((c) => c.quote.quote_id === params.preferredQuoteId) ?? null
    : null;
  const selected = preferredCompliant ?? compliant[0] ?? null;
  const replanned =
    params.preferredQuoteId !== undefined &&
    preferredCompliant === null &&
    selected !== null;

  const baseBudgetCents = parseLkrToCents(
    params.availableBudgetLkr ?? params.requirements.max_budget_lkr
  );
  const remainingBudgetLkr =
    selected !== null && selected.totalCents !== null && baseBudgetCents !== null && baseBudgetCents >= selected.totalCents
      ? formatCentsToLkr(baseBudgetCents - selected.totalCents)
      : null;

  const excludedSuppliers = evaluations
    .filter((e) => !selected || e.quote.quote_id !== selected.quote.quote_id)
    .map((e) => ({
      supplier_id: e.quote.supplier_id,
      supplier_name: e.quote.supplier_name,
      reasons:
        e.hardViolations.length > 0
          ? e.hardViolations.map((v) => v.detail)
          : ["Compliant, but higher simulated LKR total than selected supplier."],
    }));

  const whyQualified = selected
    ? [
        `Matches required quantity (${selected.quote.quantity} >= ${params.requirements.required_quantity}).`,
        `Exact verified total LKR ${formatCentsToLkr(selected.totalCents!)} within simulated budget.`,
        ...(params.requirements.max_delivery_days !== null
          ? [`Delivery in ${selected.quote.delivery_days} days meets ${params.requirements.max_delivery_days}-day deadline.`]
          : [`Delivery in ${selected.quote.delivery_days} days.`]),
        `Server-verified eligibility status: ${selected.quote.eligibility_status ?? "unknown"}.`,
      ]
    : [];

  const satisfiedRequirements = selected
    ? [
        "quantity",
        "exact_quote_math",
        "simulated_budget",
        ...(params.requirements.max_delivery_days !== null ? ["delivery_deadline"] : []),
        ...(selected.quote.eligibility_status === "eligible" ? ["supplier_eligibility"] : []),
      ]
    : [];

  const uncertainInfo = [
    ...(params.uncertainNotes ?? []),
    ...(selected?.quote.midnight_label ? [`Midnight status: ${selected.quote.midnight_label}`] : []),
  ];

  return {
    selected,
    evaluations,
    replanned,
    explanation: {
      selected_supplier_id: selected?.quote.supplier_id ?? null,
      selected_quote_id: selected?.quote.quote_id ?? null,
      why_qualified: whyQualified,
      excluded_suppliers: excludedSuppliers,
      satisfied_requirements: satisfiedRequirements,
      uncertain_information: uncertainInfo,
      expected_remaining_budget_lkr: remainingBudgetLkr,
      owner_approval_required: true,
    },
  };
}

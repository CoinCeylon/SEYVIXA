// apps/web/lib/dv3-flows.ts — Browser-safe DV3 controllers, API wrappers & Blueprint §13 label rules (T9.2b, T9.3).
//
// Security & honest prototype rules:
// - Zero `node:*` imports (runs identically in browser and Node 24+ WebCrypto tests).
// - Owner identity comes strictly from the server session cookie (`credentials: 'include'`);
//   the browser never sends `owner_id`, a hash to trust, or a key hash.
// - Wallet signs (`signMessage` for approval, `signTransaction` for escrow) and NEVER submits on-chain;
//   only `POST /api/actions/execute` submits (Blueprint §7).
// - Never asks the wallet to `signData` a bare transaction hash (Blueprint §6.5).
// - Uses only Blueprint §7 routes plus the AQT3 Blueprint §7 amendment (`POST /api/actions/simulate`, read-only).

import {
  ACTION_TWIN_SNAPSHOT_TTL_MS,
  ApiError,
  actionTwinSimulationResultSchema,
  procurementWorkflowSchema,
  sourceXSearchRunSchema,
  escrowLifecycleSummarySchema,
  type ActionTwinActionType,
  type ActionTwinCheck,
  type ActionTwinFieldDiff,
  type ActionTwinLanguage,
  type ActionTwinOutcome,
  type ActionTwinSimulateRequest,
  type ActionTwinSimulationResult,
  type ProcurementDetailResponse,
  type ProcurementWorkflow,
  type SourceXDiscoverRequest,
  type SourceXSearchRun,
  type EscrowLifecycleSummary,
  type WorkflowControlRequest,
} from '@seyvixa/shared';
import {
  WalletError,
  connectWallet,
  getAddress,
  signMessage,
  signTransaction,
  type Cip30DataSignature,
  type SupportedWalletId,
  type WalletHandle,
} from './wallet/index.ts';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/+$/, '');
export const APPROVAL_DOMAIN = 'seyvixa-approval-v1' as const;
export const PUBLISHED_RECEIPT_KEY_FINGERPRINT =
  '3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba';

export const REQUIRED_PERSISTENT_LABELS = {
  simulatedBudget: 'Simulated LKR budget — not real money',
  testnetAda: 'Cardano testnet — test ADA has no monetary value',
  buyerControlledPrototype: 'buyer-controlled prototype',
  cardanoLevel1: 'Cardano testnet escrow (buyer-controlled prototype)',
  midnightLevel2: 'Midnight toolchain demo (example contract). Supplier eligibility is simulated.',
} as const;

const HEX_64_RE = /^[0-9a-f]{64}$/;
const FORBIDDEN_CONVERSION_RE = /\b(lkr\s*(\/|to|per|=)\s*t?ada|t?ada\s*(\/|to|per|=)\s*lkr|exchange[\s_-]?rate)\b/i;

/** SessionStorage key used to pass a newly approved Screen 2 lock action + ticket to Screen 3. */
export const PENDING_ESCROW_SESSION_KEY = 'seyvixa.dv3.approvedLockAction';

export interface StoredApprovedLockSession {
  readonly action_id: string;
  readonly procurement_id: string;
  readonly action_hash: string;
  readonly ticket: string;
  readonly ticket_expires_at: string;
  readonly wallet_address: string;
}

export type ApprovalPanelPhase = 'loading' | 'ready' | 'signing' | 'rejected' | 'approved';

export interface ApprovalActionView {
  readonly action_id?: string;
  readonly action_hash?: string;
  readonly is_mock?: boolean;
  readonly procurement_id: string;
  readonly owner_id: string;
  readonly supplier_id: string;
  readonly payee_address: string;
  readonly items: ReadonlyArray<{ readonly description: string; readonly quantity: number }>;
  readonly total_lkr: string;
  readonly settlement_asset: string;
  readonly escrow_amount_tada: string;
  readonly escrow_script_address: string;
  readonly refund_deadline: string;
  readonly expiry: string;
  readonly nonce: string;
}

export interface SubmitApprovalRequest {
  readonly action_id: string;
  readonly signature: string;
  readonly key: string;
}

export interface SubmitApprovalResponse {
  readonly action_id: string;
  readonly action_hash: string;
  readonly status: 'APPROVED';
  readonly ticket: string;
  readonly ticket_expires_at: string;
}

export interface PrepareEscrowResponse {
  readonly action_id: string;
  readonly action_type: 'ESCROW_LOCK' | 'ESCROW_RELEASE' | 'ESCROW_REFUND';
  readonly unsigned_tx: string;
  readonly valid_until: string;
  readonly script_address: string;
}

export interface ExecuteActionResponse {
  readonly action_id: string;
  readonly status: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
  readonly external_ref: string | null;
}

export interface EvaluateEscrowResponse {
  readonly decision: 'ALLOW' | 'APPROVAL_REQUIRED' | 'DENY';
  readonly action_id?: string;
  readonly action_hash?: string;
  readonly approval_nonce?: string;
  readonly approval_expires_at?: string;
  readonly ticket?: string;
  readonly ticket_expires_at?: string;
  readonly reason_code?: string;
  readonly message?: string;
}

export interface ReceiptVerifyCheck {
  readonly check: number;
  readonly name: string;
  readonly status: string;
  readonly message: string;
}

export interface VerifyReceiptApiResponse {
  readonly receipt_id: string;
  readonly verdict: 'VERIFIED' | 'REJECTED' | 'UNVERIFIABLE';
  readonly view: 'full' | 'verification' | 'unknown';
  readonly fallback_label: string | null;
  readonly midnight_note: string;
  readonly checks: ReadonlyArray<ReceiptVerifyCheck>;
  readonly verification_breakdown?: {
    readonly offline_checks: ReadonlyArray<ReceiptVerifyCheck>;
    readonly online_chain_checks: ReadonlyArray<ReceiptVerifyCheck>;
    readonly midnight_checks: ReadonlyArray<ReceiptVerifyCheck>;
  };
  /** Exact signed privacy-minimised verification receipt JSON (never populated for `full` view). */
  readonly verification_receipt?: Record<string, unknown> | null;
  readonly independent_verifier_note?: string;
}

/**
 * Builds the exact standalone CLI command to independently verify a downloaded `verification` receipt
 * against the published SEYVIXA TrustOS Ed25519 receipt key fingerprint (Blueprint §6.8).
 */
export function buildIndependentVerifierCliCommand(receiptId: string): string {
  const safeId = receiptId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'receipt';
  return `node --env-file=.env tools/verifier/src/cli.ts --receipt receipt-${safeId}.json --trusted-fingerprint ${PUBLISHED_RECEIPT_KEY_FINGERPRINT}`;
}

export interface GatewayFetchOptions {
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
}

/**
 * Browser-safe RFC 8785 (JCS) canonical JSON serializer for plain JSON values.
 * Produces byte-for-byte identical output to `packages/shared/src/canonical.ts` without importing `node:util`.
 */
export function canonicalizeBrowserJson(value: unknown, depth = 0): string {
  if (depth > 256) {
    throw new TypeError('canonicalizeBrowserJson: maximum nesting depth exceeded');
  }
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError('canonicalizeBrowserJson: non-finite number');
      }
      return JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalizeBrowserJson(item, depth + 1)).join(',')}]`;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError('canonicalizeBrowserJson: non-plain object');
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record).sort();
      const parts: string[] = [];
      for (const k of keys) {
        const v = record[k];
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol') {
          throw new TypeError(`canonicalizeBrowserJson: unsupported value at key "${k}"`);
        }
        parts.push(`${JSON.stringify(k)}:${canonicalizeBrowserJson(v, depth + 1)}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalizeBrowserJson: unsupported type ${typeof value}`);
  }
}

/**
 * Computes SHA-256 over the UTF-8 canonical JSON of an action payload using standard WebCrypto.
 * Used only when rendering a marked mock action fixture that has no server-supplied `action_hash`.
 */
export async function computeBrowserActionHashHex(actionPayload: Record<string, unknown>): Promise<string> {
  const canonical = canonicalizeBrowserJson(actionPayload);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Builds the exact canonical message the wallet signs for `POST /api/approvals` (Blueprint §6.5, D37).
 * Matches `approvalMessage` in `apps/api/src/approvals.ts`.
 * Refuses invalid hashes so the wallet can NEVER be asked to `signData` a bare transaction hash.
 */
export function buildCanonicalApprovalMessage(input: {
  readonly action_hash: string;
  readonly nonce: string;
  readonly expires_at: string;
}): string {
  const normalizedHash = input.action_hash.trim().toLowerCase();
  if (!HEX_64_RE.test(normalizedHash)) {
    throw new Error('INVALID_ACTION_HASH: action_hash must be a 64-character lowercase hex SHA-256 digest.');
  }
  if (input.nonce.trim().length === 0) {
    throw new Error('INVALID_NONCE: approval nonce must not be empty.');
  }
  if (input.expires_at.trim().length === 0 || Number.isNaN(Date.parse(input.expires_at))) {
    throw new Error('INVALID_EXPIRY: approval expires_at must be a valid ISO-8601 timestamp.');
  }
  return canonicalizeBrowserJson({
    domain: APPROVAL_DOMAIN,
    action_hash: normalizedHash,
    nonce: input.nonce,
    expires_at: input.expires_at,
  });
}

/**
 * Validates that text shown on UI panels never contains forbidden LKR <-> ADA conversion claims.
 */
export function containsForbiddenConversionClaim(text: string): boolean {
  return FORBIDDEN_CONVERSION_RE.test(text);
}

async function gatewayJsonRequest<T>(
  path: string,
  init: RequestInit,
  options: GatewayFetchOptions = {},
): Promise<T> {
  const baseUrl = (options.baseUrl ?? API_BASE_URL).replace(/\/+$/, '');
  const doFetch =
    options.fetch ??
    (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
  if (!doFetch) {
    throw new ApiError(0, 'FETCH_UNAVAILABLE', 'fetch is not available in this environment.');
  }

  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  let res: Response;
  try {
    res = await doFetch(url, {
      credentials: 'include',
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ApiError(0, 'NETWORK_UNREACHABLE', msg);
  }

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const body = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    const code =
      body !== null && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : `HTTP_${String(res.status)}`;
    const msg =
      body !== null && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : code;
    throw new ApiError(res.status, code, msg, body);
  }

  return body as T;
}

/** Submits `{ action_id, signature, key }` to `POST /api/approvals` (strict 3-field body). */
export async function postApproval(
  input: SubmitApprovalRequest,
  options?: GatewayFetchOptions,
): Promise<SubmitApprovalResponse> {
  return gatewayJsonRequest<SubmitApprovalResponse>(
    '/api/approvals',
    {
      method: 'POST',
      body: JSON.stringify({
        action_id: input.action_id,
        signature: input.signature,
        key: input.key,
      }),
    },
    options,
  );
}

/** Evaluates an owner-initiated escrow action (`ESCROW_LOCK`, `ESCROW_RELEASE`, `ESCROW_REFUND`). */
export async function postEvaluateEscrow(
  input: {
    readonly tool: 'ESCROW_LOCK' | 'ESCROW_RELEASE' | 'ESCROW_REFUND';
    readonly resource: string;
    readonly parameters: Record<string, unknown>;
  },
  options?: GatewayFetchOptions,
): Promise<EvaluateEscrowResponse> {
  return gatewayJsonRequest<EvaluateEscrowResponse>(
    '/api/actions/evaluate',
    {
      method: 'POST',
      body: JSON.stringify({
        tool: input.tool,
        resource: input.resource,
        parameters: input.parameters,
      }),
    },
    options,
  );
}

/**
 * Calls the owner-controlled connected AI procurement workflow route (`POST /api/procurements/:id/workflow`).
 * Requires an authenticated owner session cookie (`credentials: 'include'`). Never uses mock execution.
 */
export async function postWorkflowControl(
  procurementId: string,
  input: WorkflowControlRequest,
  options?: GatewayFetchOptions,
): Promise<ProcurementWorkflow> {
  const raw = await gatewayJsonRequest<{ workflow: unknown }>(
    `/api/procurements/${encodeURIComponent(procurementId)}/workflow`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    options,
  );
  return procurementWorkflowSchema.parse(raw.workflow);
}

/**
 * Triggers owner-authenticated SourceX AI live supplier discovery (`POST /api/procurements/:id/sourcex/discover`).
 * Routes through the Policy Gateway (explicit resource:sourcex/search & resource:sourcex/fetch grants,
 * single-use tickets, and server-side Serper + DNS-pinned HTTPS connector). Never exposes API keys to the browser.
 */
export async function postSourceXDiscover(
  procurementId: string,
  input: SourceXDiscoverRequest,
  options?: GatewayFetchOptions,
): Promise<{ run: SourceXSearchRun; history: SourceXSearchRun[] }> {
  const raw = await gatewayJsonRequest<{ run: unknown; history: unknown }>(
    `/api/procurements/${encodeURIComponent(procurementId)}/sourcex/discover`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    options,
  );
  const run = sourceXSearchRunSchema.parse(raw.run);
  const history = Array.isArray(raw.history) ? raw.history.map((item) => sourceXSearchRunSchema.parse(item)) : [run];
  return { run, history };
}

/**
 * Triggers owner-authenticated Cardano Preprod escrow reconciliation (`POST /api/procurements/:id/escrow/reconcile`).
 * Queries Preprod chain status for open EXECUTING/UNKNOWN actions and returns the authoritative 9-state lifecycle.
 */
export async function postEscrowReconcile(
  procurementId: string,
  options?: GatewayFetchOptions,
): Promise<{ lifecycle: EscrowLifecycleSummary; reconciled_count: number }> {
  const raw = await gatewayJsonRequest<{ lifecycle: unknown; reconciled_count: unknown }>(
    `/api/procurements/${encodeURIComponent(procurementId)}/escrow/reconcile`,
    { method: 'POST', body: JSON.stringify({}) },
    options,
  );
  return {
    lifecycle: escrowLifecycleSummarySchema.parse(raw.lifecycle),
    reconciled_count: typeof raw.reconciled_count === 'number' ? raw.reconciled_count : 0,
  };
}

/**
 * Calls the read-only ActionTwin simulation endpoint (`POST /api/actions/simulate`, AQT3).
 * Never reserves funds, creates tickets, consumes nonces/approvals, or submits transactions.
 */
export async function postSimulateAction(
  input: ActionTwinSimulateRequest,
  options?: GatewayFetchOptions,
): Promise<ActionTwinSimulationResult> {
  const raw = await gatewayJsonRequest<unknown>(
    '/api/actions/simulate',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    options,
  );
  return actionTwinSimulationResultSchema.parse(raw);
}

function lkrToCents(value: string): bigint {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return 0n;
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2] ?? '0');
  const frac = BigInt((match[3] ?? '').padEnd(2, '0'));
  return sign * (whole * 100n + frac);
}

function centsToLkr(cents: bigint): string {
  const safe = cents < 0n ? 0n : cents;
  const whole = safe / 100n;
  const frac = safe % 100n;
  return `${whole.toString()}.${frac.toString().padStart(2, '0')}`;
}

function mockSha256HexFromString(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  const chunk = (h1 >>> 0).toString(16).padStart(8, '0');
  return chunk.repeat(8);
}

function buildOfflineLocalizedExplanation(
  lang: ActionTwinLanguage,
  outcome: ActionTwinOutcome,
  supplierName: string,
  proposedLkr: string,
  reasonCodes: ReadonlyArray<string>,
): ActionTwinSimulationResult['explanation'] {
  const reasonText = reasonCodes.length > 0 ? reasonCodes.join(', ') : 'NONE';
  if (lang === 'ta') {
    const summary =
      outcome === 'WOULD_DENY'
        ? `மாதிரி மதிப்பீட்டில் LKR ${proposedLkr} (${supplierName}) செயல்பாடு மறுக்கப்படும் (${reasonText}).`
        : outcome === 'WOULD_ALLOW'
          ? `மாதிரி மதிப்பீட்டில் LKR ${proposedLkr} (${supplierName}) விதிகளுக்குள் உள்ளது.`
          : `மாதிரி மதிப்பீட்டில் LKR ${proposedLkr} (${supplierName}) உரிமையாளர் கையொப்ப ஒப்புதல் தேவைப்படும்.`;
    return {
      language: 'ta',
      summary,
      passed_summary: `தேர்ச்சி பெற்ற சோதனைகள்: ${8 - reasonCodes.length} (மாதிரி தரவு).`,
      failed_summary: reasonCodes.length > 0 ? `தடை காரணங்கள்: ${reasonText}` : 'தடை எதுவும் இல்லை.',
      next_action:
        outcome === 'WOULD_DENY'
          ? 'விதிமீறல் காரணங்களை சரிசெய்து மீண்டும் முன்னோட்டத்தை இயக்கவும்.'
          : 'செயல்பாட்டை செயல்படுத்த நேரடி கேட்வேயுடன் இணைத்து ஒப்புதல் அளிக்கவும்.',
      source: 'deterministic_template',
    };
  }
  if (lang === 'si') {
    const summary =
      outcome === 'WOULD_DENY'
        ? `නියැදි පරීක්ෂණයේදී LKR ${proposedLkr} (${supplierName}) ක්‍රියාව ප්‍රතික්ෂේප වේ (${reasonText}).`
        : outcome === 'WOULD_ALLOW'
          ? `නියැදි පරීක්ෂණයේදී LKR ${proposedLkr} (${supplierName}) නීතිවලට අනුකූල වේ.`
          : `නියැදි පරීක්ෂණයේදී LKR ${proposedLkr} (${supplierName}) සඳහා හිමිකරුගේ අනුමැතිය අවශ්‍ය වේ.`;
    return {
      language: 'si',
      summary,
      passed_summary: `සමත් වූ පරීක්ෂණ: ${8 - reasonCodes.length} (නියැදි දත්ත).`,
      failed_summary: reasonCodes.length > 0 ? `ප්‍රතික්ෂේප හේතු: ${reasonText}` : 'ප්‍රතික්ෂේප හේතු නොමැත.',
      next_action:
        outcome === 'WOULD_DENY'
          ? 'ප්‍රතිපත්ති ගැටළු විසඳා නැවත පෙරදසුන ධාවනය කරන්න.'
          : 'සජීවී ගේට්වේ සමඟ සම්බන්ධ වී අනුමැතිය ලබා දෙන්න.',
      source: 'deterministic_template',
    };
  }
  const summary =
    outcome === 'WOULD_DENY'
      ? `Offline mock preview: ${supplierName} for LKR ${proposedLkr} would be DENIED (${reasonText}).`
      : outcome === 'WOULD_ALLOW'
        ? `Offline mock preview: ${supplierName} for LKR ${proposedLkr} passes local fixture checks.`
        : `Offline mock preview: ${supplierName} for LKR ${proposedLkr} requires explicit owner CIP-30 approval.`;
  return {
    language: 'en',
    summary,
    passed_summary: `${Math.max(0, 8 - reasonCodes.length)} checks passed against offline mock fixtures.`,
    failed_summary: reasonCodes.length > 0 ? `Denied / blocked codes: ${reasonText}` : 'No policy blockers detected in mock fixture.',
    next_action:
      outcome === 'WOULD_DENY'
        ? 'Adjust the parameters or supplier selection and re-run the preview.'
        : 'Connect to the live gateway and run Evaluate + CIP-30 Sign & Submit Approval to proceed.',
    source: 'deterministic_template',
  };
}

/**
 * Builds an explicit offline mock preview when the gateway API is unreachable.
 * Always labeled `Mock fixture preview` via `limitations` and `explanation` so mock values are never confused with live gateway authority.
 */
export function buildOfflineActionTwinPreview(input: {
  readonly detail: ProcurementDetailResponse;
  readonly request: ActionTwinSimulateRequest;
  readonly evaluatedAtIso?: string;
}): ActionTwinSimulationResult {
  const { detail, request } = input;
  const evaluatedAtMs = input.evaluatedAtIso ? Date.parse(input.evaluatedAtIso) : Date.now();
  const safeEvaluatedMs = Number.isNaN(evaluatedAtMs) ? Date.now() : evaluatedAtMs;
  const evaluatedAt = new Date(safeEvaluatedMs).toISOString();
  const snapshotExpiresAt = new Date(safeEvaluatedMs + ACTION_TWIN_SNAPSHOT_TTL_MS).toISOString();

  const quote =
    detail.quotes.find((q) => q.id === request.quote_id) ??
    detail.quotes[0] ??
    null;
  const quoteRecord = (
    quote?.quote_data && typeof quote.quote_data === 'object' && !Array.isArray(quote.quote_data)
      ? quote.quote_data
      : {}
  ) as Record<string, unknown>;
  const supplierName =
    typeof quoteRecord.supplier_name === 'string' && quoteRecord.supplier_name.trim().length > 0
      ? quoteRecord.supplier_name
      : 'Selected Supplier';
  const itemDesc =
    typeof quoteRecord.item === 'string' && quoteRecord.item.trim().length > 0
      ? quoteRecord.item
      : detail.procurement.description;
  const baseQty =
    typeof quoteRecord.quantity === 'number' && Number.isInteger(quoteRecord.quantity)
      ? quoteRecord.quantity
      : 100;

  const whatIf = request.what_if;
  const isHypothetical = Boolean(whatIf && Object.keys(whatIf).some((k) => k !== 'language'));
  const lang: ActionTwinLanguage = request.language ?? whatIf?.language ?? 'en';

  const originalBudgetCents = lkrToCents(detail.procurement.budget);
  const committedCents =
    'stub' in detail.budget ? 0n : lkrToCents(detail.budget.committed_lkr);
  const reservedCents =
    'stub' in detail.budget ? 0n : lkrToCents(detail.budget.reserved_lkr);
  const baselineAvailableCents =
    whatIf?.available_budget_lkr !== undefined
      ? lkrToCents(whatIf.available_budget_lkr)
      : 'stub' in detail.budget
        ? originalBudgetCents
        : lkrToCents(detail.budget.remaining_lkr);

  const quoteAmountCents = quote ? lkrToCents(quote.amount) : originalBudgetCents;
  const proposedCents =
    whatIf?.amount_lkr !== undefined ? lkrToCents(whatIf.amount_lkr) : quoteAmountCents;
  const effectiveQty = whatIf?.quantity ?? baseQty;
  const actionType: ActionTwinActionType = request.action_type;
  const canReuseReservation =
    whatIf?.available_budget_lkr === undefined &&
    actionType !== 'BUDGET_RESERVE' &&
    reservedCents > 0n &&
    proposedCents <= reservedCents;
  const effectiveAvailableCents = canReuseReservation
    ? baselineAvailableCents + proposedCents
    : baselineAvailableCents;

  const grantRevoked = whatIf?.agent_grant_revoked === true;
  const grantExpired = whatIf?.agent_grant_expired === true;
  const quoteExpired = whatIf?.quote_expired === true;
  const eligText = String(quoteRecord.eligibility_status ?? '').toLowerCase();
  const baseEligible = eligText === 'eligible' || eligText === 'true' || eligText === '';
  const supplierEligibility =
    whatIf?.supplier_eligibility ?? (baseEligible ? 'eligible' : 'ineligible');
  const payeeAddress =
    whatIf?.payee_address ??
    'addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3jcu5d8ps7zex2k2xt3uqxgjqnnj83ws8lhrn648jjxtwq2ytjqp';
  const payeeValid = payeeAddress.startsWith('addr_test1');

  const budgetOverflow = proposedCents > effectiveAvailableCents;
  const shortfallCents = budgetOverflow ? proposedCents - effectiveAvailableCents : 0n;
  const projectedRemainingCents = budgetOverflow ? 0n : effectiveAvailableCents - proposedCents;
  const utilPct =
    originalBudgetCents > 0n
      ? Number(((proposedCents * 10000n) / originalBudgetCents)) / 100
      : 0;

  const reasonCodes: string[] = [];
  if (grantRevoked) reasonCodes.push('GRANT_REVOKED');
  if (grantExpired) reasonCodes.push('GRANT_EXPIRED');
  if (supplierEligibility !== 'eligible') reasonCodes.push('SUPPLIER_INELIGIBLE');
  if (quoteExpired) reasonCodes.push('QUOTE_EXPIRED');
  if (budgetOverflow) reasonCodes.push('BUDGET_EXCEEDED');
  if (!payeeValid) reasonCodes.push('INVALID_PAYEE_ADDRESS');

  const outcome: ActionTwinOutcome =
    reasonCodes.length > 0
      ? 'WOULD_DENY'
      : actionType === 'BUDGET_RESERVE' || actionType === 'PROPOSE_PURCHASE'
        ? 'WOULD_ALLOW'
        : 'WOULD_REQUIRE_APPROVAL';

  const checks: ActionTwinCheck[] = [
    {
      key: 'agent_authority',
      label: 'Agent Grant Authority & Revocation',
      status: grantRevoked || grantExpired ? 'FAIL' : 'PASS',
      authority: grantRevoked || grantExpired ? 'HYPOTHETICAL_ASSUMPTION' : 'DETERMINISTIC_SERVER',
      ...(grantRevoked ? { reason_code: 'GRANT_REVOKED' } : grantExpired ? { reason_code: 'GRANT_EXPIRED' } : {}),
      detail: grantRevoked
        ? 'Hypothetical toggle: agent grant marked revoked.'
        : grantExpired
          ? 'Hypothetical toggle: agent grant marked expired.'
          : 'Active scoped procurement/finance grant present in fixture.',
    },
    {
      key: 'resource_scope',
      label: 'Resource Scope Binding',
      status: 'PASS',
      authority: 'DETERMINISTIC_SERVER',
      detail: `Action ${actionType} targets procurement ${detail.procurement.id}.`,
    },
    {
      key: 'supplier_eligibility',
      label: 'Supplier Eligibility',
      status: supplierEligibility === 'eligible' ? 'PASS' : 'FAIL',
      authority: whatIf?.supplier_eligibility ? 'HYPOTHETICAL_ASSUMPTION' : 'DETERMINISTIC_SERVER',
      ...(supplierEligibility !== 'eligible' ? { reason_code: 'SUPPLIER_INELIGIBLE' } : {}),
      detail:
        supplierEligibility === 'eligible'
          ? `${supplierName} eligibility passed in fixture.`
          : `${supplierName} is marked ${supplierEligibility}.`,
    },
    {
      key: 'quotation_integrity',
      label: 'Quotation Validity & Integrity',
      status: quoteExpired ? 'FAIL' : quote ? 'PASS' : 'WARN',
      authority: quoteExpired ? 'HYPOTHETICAL_ASSUMPTION' : 'DETERMINISTIC_SERVER',
      ...(quoteExpired ? { reason_code: 'QUOTE_EXPIRED' } : {}),
      detail: quoteExpired
        ? 'Hypothetical toggle: supplier quotation marked expired.'
        : quote
          ? `Quote ${quote.id} total ${quote.amount} LKR verified in fixture.`
          : 'No stored quotation selected.',
    },
    {
      key: 'budget_validation',
      label: 'Simulated LKR BudgetGuard Check',
      status: budgetOverflow ? 'FAIL' : 'PASS',
      authority:
        whatIf?.amount_lkr !== undefined || whatIf?.available_budget_lkr !== undefined
          ? 'HYPOTHETICAL_ASSUMPTION'
          : 'DETERMINISTIC_SERVER',
      ...(budgetOverflow ? { reason_code: 'BUDGET_EXCEEDED' } : {}),
      detail: budgetOverflow
        ? `Proposed ${centsToLkr(proposedCents)} LKR exceeds available ${centsToLkr(baselineAvailableCents)} LKR.`
        : `Proposed ${centsToLkr(proposedCents)} LKR fits within ${centsToLkr(baselineAvailableCents)} LKR available.`,
    },
    {
      key: 'payee_binding',
      label: 'Cardano Preprod Payee Address',
      status: payeeValid ? 'PASS' : 'FAIL',
      authority: whatIf?.payee_address ? 'HYPOTHETICAL_ASSUMPTION' : 'DETERMINISTIC_SERVER',
      ...(!payeeValid ? { reason_code: 'INVALID_PAYEE_ADDRESS' } : {}),
      detail: payeeValid
        ? 'Supplier payee address matches Cardano Preprod addr_test1 format.'
        : 'Payee address is not a valid Cardano Preprod addr_test1 address.',
    },
    {
      key: 'approval_integrity',
      label: 'Owner Confirmation & Nonce Policy',
      status: actionType === 'BUDGET_RESERVE' || actionType === 'PROPOSE_PURCHASE' ? 'NOT_APPLICABLE' : 'WARN',
      authority: 'DETERMINISTIC_SERVER',
      detail:
        actionType === 'BUDGET_RESERVE' || actionType === 'PROPOSE_PURCHASE'
          ? 'No CIP-30 approval required for read/proposal step.'
          : 'Owner CIP-30 wallet signature over canonical action_hash required prior to execution.',
    },
    {
      key: 'escrow_conditions',
      label: 'Cardano Preprod Escrow Readiness',
      status: 'PASS',
      authority: 'DETERMINISTIC_SERVER',
      detail: 'Fixed demo Preprod escrow preview (5.000000 tADA, buyer-controlled prototype).',
    },
  ];

  const changedFields: ActionTwinFieldDiff[] = [];
  if (proposedCents !== quoteAmountCents) {
    changedFields.push({
      field: 'amount_lkr',
      original_value: centsToLkr(quoteAmountCents),
      revised_value: centsToLkr(proposedCents),
      material: true,
    });
  }
  if (effectiveQty !== baseQty) {
    changedFields.push({
      field: 'quantity',
      original_value: String(baseQty),
      revised_value: String(effectiveQty),
      material: true,
    });
  }

  const baseHash = mockSha256HexFromString(`${detail.procurement.id}:${quote?.id ?? 'none'}:${actionType}`);
  const revisedHash = mockSha256HexFromString(
    `${detail.procurement.id}:${quote?.id ?? 'none'}:${actionType}:${centsToLkr(proposedCents)}:${effectiveQty}:${payeeAddress}`,
  );

  return {
    simulation_id: '77777777-0000-4000-8000-000000000001',
    procurement_id: detail.procurement.id,
    action_hash: revisedHash,
    original_action_hash: baseHash,
    evaluated_at: evaluatedAt,
    snapshot_expires_at: snapshotExpiresAt,
    snapshot_ttl_seconds: 120,
    freshness_status: 'FRESH',
    snapshot_fingerprint: mockSha256HexFromString(`${evaluatedAt}:${centsToLkr(baselineAvailableCents)}`),
    policy_version: 'actiontwin-offline-mock-v1',
    is_hypothetical: isHypothetical,
    simulation_mode: 'READ_ONLY_PREVIEW',
    simulation_outcome: outcome,
    context: {
      action_type: actionType,
      quote_id: quote?.id ?? null,
      action_id: request.action_id ?? null,
      supplier_id: quote?.supplier_id ?? null,
      supplier_name: supplierName,
      item_description: itemDesc,
      quantity: effectiveQty,
    },
    checks,
    reason_codes: reasonCodes,
    financial_impact: {
      original_budget_lkr: centsToLkr(originalBudgetCents),
      committed_lkr: centsToLkr(committedCents),
      active_reservations_lkr: centsToLkr(reservedCents),
      available_budget_lkr: centsToLkr(baselineAvailableCents),
      proposed_expenditure_lkr: centsToLkr(proposedCents),
      projected_remaining_lkr: centsToLkr(projectedRemainingCents),
      utilisation_pct: Math.min(1000, Math.max(0, utilPct)),
      shortfall_lkr: centsToLkr(shortfallCents),
      existing_reservation_reused: canReuseReservation,
      duplicate_reservation_warning: actionType === 'BUDGET_RESERVE' && reservedCents > 0n,
      budget_overflow: budgetOverflow,
      concurrent_pressure_warning: reservedCents > 0n && !canReuseReservation,
      amount_changed_from_quote: proposedCents !== quoteAmountCents,
      currency_label: REQUIRED_PERSISTENT_LABELS.simulatedBudget,
    },
    transaction_preview: {
      action_type: actionType,
      network: 'preprod',
      script_address: 'addr_test1wqag3rt979nep9g2wtdwu8mr4gz6m4kjdpp5zp705km8wys6t2kla',
      escrow_amount_tada: '5.000000',
      settlement_asset: 'tADA',
      buyer_key_hash: null,
      supplier_payee_address: payeeAddress,
      supplier_key_hash: null,
      refund_deadline: null,
      approval_expiry: null,
      required_signer_key_hash: null,
      commitment_status: 'COMPUTABLE_AT_EVALUATE',
      escrow_state: whatIf?.escrow_state ?? 'none',
      inspection_stage: 'EXPECTED_CONDITIONS',
      expected_conditions: [
        'Offline mock fixture preview — actual escrow requires live gateway evaluation and CIP-30 approval.',
        'Fixed 5.000000 tADA buyer-controlled Cardano Preprod prototype escrow; no LKR-to-tADA conversion.',
      ],
      testnet_label: REQUIRED_PERSISTENT_LABELS.testnetAda,
    },
    changed_fields: changedFields,
    requires_new_approval: changedFields.some((d) => d.material),
    approval_status_note:
      changedFields.length > 0
        ? 'Hypothetical changes altered canonical payload; fresh gateway evaluation and CIP-30 signature would be required.'
        : 'Preview matches baseline mock quote.',
    explanation: buildOfflineLocalizedExplanation(lang, outcome, supplierName, centsToLkr(proposedCents), reasonCodes),
    limitations: [
      'Mock fixture preview (gateway offline): connect to the live API gateway for authoritative server-side simulation.',
      'Simulation never authorises execution, reserves funds, or creates execution tickets.',
    ],
  };
}

/** Prepares an unsigned escrow transaction via Blueprint §7 prepare routes (never submits). */
export async function postPrepareEscrow(
  kind: 'lock' | 'release' | 'refund',
  escrowId: string,
  actionId: string,
  options?: GatewayFetchOptions,
): Promise<PrepareEscrowResponse> {
  const path =
    kind === 'lock'
      ? '/api/escrows'
      : `/api/escrows/${encodeURIComponent(escrowId)}/${kind}`;
  return gatewayJsonRequest<PrepareEscrowResponse>(
    path,
    {
      method: 'POST',
      body: JSON.stringify({ action_id: actionId }),
    },
    options,
  );
}

/** Submits a wallet-signed transaction exclusively via `POST /api/actions/execute` (Blueprint §7). */
export async function postExecuteEscrow(
  input: {
    readonly action_id: string;
    readonly ticket?: string;
    readonly signed_tx: string;
  },
  options?: GatewayFetchOptions,
): Promise<ExecuteActionResponse> {
  const payload: Record<string, string> = {
    action_id: input.action_id,
    signed_tx: input.signed_tx,
  };
  if (typeof input.ticket === 'string' && input.ticket.trim().length > 0) {
    payload.ticket = input.ticket.trim();
  }
  return gatewayJsonRequest<ExecuteActionResponse>(
    '/api/actions/execute',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    options,
  );
}

/** Calls `GET /api/receipts/:id/verify` (server convenience wrapper around `@seyvixa/verifier`). */
export async function getReceiptVerification(
  receiptId: string,
  options?: GatewayFetchOptions,
): Promise<VerifyReceiptApiResponse> {
  return gatewayJsonRequest<VerifyReceiptApiResponse>(
    `/api/receipts/${encodeURIComponent(receiptId)}/verify`,
    { method: 'GET' },
    options,
  );
}

export interface ApprovalFlowDeps {
  readonly connectWallet?: (preferred?: SupportedWalletId) => Promise<WalletHandle>;
  readonly getAddress?: (handle: WalletHandle) => Promise<string>;
  readonly signMessage?: (
    handle: WalletHandle,
    address: string,
    utf8Message: string,
  ) => Promise<Cip30DataSignature>;
  readonly postApproval?: (req: SubmitApprovalRequest) => Promise<SubmitApprovalResponse>;
}

export type ApprovalFlowOutcome =
  | {
      readonly phase: 'approved';
      readonly walletAddress: string;
      readonly signedMessage: string;
      readonly signature: string;
      readonly key: string;
      readonly response: SubmitApprovalResponse;
    }
  | {
      readonly phase: 'rejected';
      readonly errorCode: string;
      readonly errorMessage: string;
      readonly walletAddress: string | null;
    };

export interface ApprovalPanelViewModel {
  readonly showSkeleton: boolean;
  readonly headerBadgeText: string;
  readonly showErrorBanner: boolean;
  readonly showApprovedCard: boolean;
  readonly signButtonText: string;
  readonly signButtonDisabled: boolean;
  readonly actionInputDisabled: boolean;
}

/**
 * Pure state-to-UI mapping used by `ApprovalPanel.tsx` across all 5 T9.2b states:
 * `loading`, `ready`, `signing`, `rejected`, and `approved`.
 */
export function deriveApprovalPanelViewModel(input: {
  readonly phase: ApprovalPanelPhase;
  readonly computedHash: string;
  readonly errorCode: string | null;
  readonly hasApprovedSession: boolean;
}): ApprovalPanelViewModel {
  const { phase, computedHash, errorCode, hasApprovedSession } = input;
  if (phase === 'loading') {
    return {
      showSkeleton: true,
      headerBadgeText: 'LOADING',
      showErrorBanner: false,
      showApprovedCard: false,
      signButtonText: 'Sign & Submit Approval',
      signButtonDisabled: true,
      actionInputDisabled: true,
    };
  }
  const headerBadgeText =
    phase === 'approved'
      ? 'APPROVED'
      : phase === 'rejected'
        ? `REJECTED (${errorCode ?? 'UNKNOWN_ERROR'})`
        : phase === 'signing'
          ? 'SIGNING...'
          : 'APPROVAL REQUIRED';

  return {
    showSkeleton: false,
    headerBadgeText,
    showErrorBanner: phase === 'rejected' && Boolean(errorCode),
    showApprovedCard: phase === 'approved' && hasApprovedSession,
    signButtonText:
      phase === 'signing'
        ? 'Signing with CIP-30 Wallet & Submitting...'
        : 'Sign & Submit Approval',
    signButtonDisabled: phase === 'signing' || computedHash.trim().length !== 64,
    actionInputDisabled: phase === 'signing' || phase === 'approved',
  };
}

/**
 * Executes the Screen 2 T9.2b approval flow:
 *   1. Connects CIP-30 Preprod wallet & reads buyer testnet address
 *   2. Rebuilds exact canonical approval JSON `{ domain, action_hash, nonce, expires_at }`
 *   3. Signs via CIP-30 `signMessage` (never signs a bare tx hash)
 *   4. Posts `{ action_id, signature, key }` to `POST /api/approvals`
 *   5. Surfaces real server or wallet error code on failure (`rejected` phase)
 */
export async function runApprovalSigningFlow(
  input: {
    readonly actionId: string;
    readonly actionHash: string;
    readonly nonce: string;
    readonly expiresAt: string;
    readonly preferredWallet?: SupportedWalletId;
  },
  deps: ApprovalFlowDeps = {},
): Promise<ApprovalFlowOutcome> {
  const doConnect = deps.connectWallet ?? ((w?: SupportedWalletId) => connectWallet(w));
  const doGetAddress = deps.getAddress ?? ((h: WalletHandle) => getAddress(h));
  const doSignMsg =
    deps.signMessage ??
    ((h: WalletHandle, addr: string, msg: string) => signMessage(addr, msg, { handle: h }));
  const doPostApproval = deps.postApproval ?? ((req: SubmitApprovalRequest) => postApproval(req));

  let walletAddress: string | null = null;
  try {
    const trimmedId = input.actionId.trim();
    if (trimmedId.length === 0) {
      return {
        phase: 'rejected',
        errorCode: 'MISSING_ACTION_ID',
        errorMessage: 'Evaluate an ESCROW_LOCK action first so an action_id exists to approve.',
        walletAddress: null,
      };
    }

    const signedMessage = buildCanonicalApprovalMessage({
      action_hash: input.actionHash,
      nonce: input.nonce,
      expires_at: input.expiresAt,
    });

    const handle = await doConnect(input.preferredWallet);
    walletAddress = await doGetAddress(handle);
    const cip30 = await doSignMsg(handle, walletAddress, signedMessage);

    const response = await doPostApproval({
      action_id: trimmedId,
      signature: cip30.signature,
      key: cip30.key,
    });

    return {
      phase: 'approved',
      walletAddress,
      signedMessage,
      signature: cip30.signature,
      key: cip30.key,
      response,
    };
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      return {
        phase: 'rejected',
        errorCode: err.code,
        errorMessage: err.message,
        walletAddress,
      };
    }
    if (err instanceof WalletError) {
      return {
        phase: 'rejected',
        errorCode: err.code,
        errorMessage: err.message,
        walletAddress,
      };
    }
    const message = err instanceof Error ? err.message : String(err);
    const prefixMatch = /^([A-Z0-9_]+):\s*(.*)$/.exec(message);
    return {
      phase: 'rejected',
      errorCode: prefixMatch ? prefixMatch[1]! : 'APPROVAL_FAILED',
      errorMessage: prefixMatch ? prefixMatch[2]! : message,
      walletAddress,
    };
  }
}

export interface EscrowFlowDeps {
  readonly connectWallet?: (preferred?: SupportedWalletId) => Promise<WalletHandle>;
  readonly getAddress?: (handle: WalletHandle) => Promise<string>;
  readonly signTransaction?: (
    handle: WalletHandle,
    unsignedTxCborHex: string,
    options?: { readonly partialSign?: boolean },
  ) => Promise<string>;
  readonly prepareEscrow?: (
    kind: 'lock' | 'release' | 'refund',
    escrowId: string,
    actionId: string,
  ) => Promise<PrepareEscrowResponse>;
  readonly executeEscrow?: (input: {
    readonly action_id: string;
    readonly ticket?: string;
    readonly signed_tx: string;
  }) => Promise<ExecuteActionResponse>;
}

export type EscrowFlowOutcome =
  | {
      readonly ok: true;
      readonly walletAddress: string;
      readonly prepared: PrepareEscrowResponse;
      readonly executed: ExecuteActionResponse;
    }
  | {
      readonly ok: false;
      readonly errorCode: string;
      readonly errorMessage: string;
    };

function decodeEvenHex(hex: string, label: string): Uint8Array {
  const trimmed = hex.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length % 2 !== 0 || !/^[0-9a-f]+$/.test(trimmed)) {
    throw new WalletError('INVALID_TX', `${label} must be a non-empty even-length hex CBOR string.`);
  }
  const out = new Uint8Array(trimmed.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function encodeHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function readCborHeader(
  bytes: Uint8Array,
  offset: number,
): { readonly major: number; readonly ai: number; readonly arg: bigint | null; readonly headerEnd: number } {
  if (offset >= bytes.length) {
    throw new WalletError('INVALID_TX', 'Unexpected end of CBOR payload.');
  }
  const ib = bytes[offset]!;
  const major = ib >> 5;
  const ai = ib & 0x1f;
  if (ai < 24) {
    return { major, ai, arg: BigInt(ai), headerEnd: offset + 1 };
  }
  if (ai === 24) {
    if (offset + 2 > bytes.length) throw new WalletError('INVALID_TX', 'Truncated 1-byte CBOR header.');
    return { major, ai, arg: BigInt(bytes[offset + 1]!), headerEnd: offset + 2 };
  }
  if (ai === 25) {
    if (offset + 3 > bytes.length) throw new WalletError('INVALID_TX', 'Truncated 2-byte CBOR header.');
    return { major, ai, arg: BigInt((bytes[offset + 1]! << 8) | bytes[offset + 2]!), headerEnd: offset + 3 };
  }
  if (ai === 26) {
    if (offset + 5 > bytes.length) throw new WalletError('INVALID_TX', 'Truncated 4-byte CBOR header.');
    const u32 =
      ((bytes[offset + 1]! << 24) |
        (bytes[offset + 2]! << 16) |
        (bytes[offset + 3]! << 8) |
        bytes[offset + 4]!) >>>
      0;
    return { major, ai, arg: BigInt(u32), headerEnd: offset + 5 };
  }
  if (ai === 27) {
    if (offset + 9 > bytes.length) throw new WalletError('INVALID_TX', 'Truncated 8-byte CBOR header.');
    let u64 = 0n;
    for (let i = 1; i <= 8; i++) {
      u64 = (u64 << 8n) | BigInt(bytes[offset + i]!);
    }
    return { major, ai, arg: u64, headerEnd: offset + 9 };
  }
  if (ai === 31) {
    return { major, ai, arg: null, headerEnd: offset + 1 };
  }
  throw new WalletError('INVALID_TX', `Invalid CBOR additional information (${ai}).`);
}

function skipCborItem(bytes: Uint8Array, offset: number): number {
  const h = readCborHeader(bytes, offset);
  if (h.major === 0 || h.major === 1) {
    if (h.arg === null) throw new WalletError('INVALID_TX', 'Indefinite integer is invalid CBOR.');
    return h.headerEnd;
  }
  if (h.major === 2 || h.major === 3) {
    if (h.arg === null) {
      let pos = h.headerEnd;
      while (pos < bytes.length && bytes[pos] !== 0xff) {
        const ch = readCborHeader(bytes, pos);
        if (ch.major !== h.major || ch.arg === null) {
          throw new WalletError('INVALID_TX', 'Invalid indefinite string chunk in CBOR.');
        }
        pos = skipCborItem(bytes, pos);
      }
      if (pos >= bytes.length) throw new WalletError('INVALID_TX', 'Unterminated indefinite CBOR string.');
      return pos + 1;
    }
    const end = h.headerEnd + Number(h.arg);
    if (end > bytes.length) throw new WalletError('INVALID_TX', 'Truncated CBOR byte/text string.');
    return end;
  }
  if (h.major === 4) {
    if (h.arg === null) {
      let pos = h.headerEnd;
      while (pos < bytes.length && bytes[pos] !== 0xff) {
        pos = skipCborItem(bytes, pos);
      }
      if (pos >= bytes.length) throw new WalletError('INVALID_TX', 'Unterminated indefinite CBOR array.');
      return pos + 1;
    }
    let pos = h.headerEnd;
    for (let i = 0n; i < h.arg; i++) {
      pos = skipCborItem(bytes, pos);
    }
    return pos;
  }
  if (h.major === 5) {
    if (h.arg === null) {
      let pos = h.headerEnd;
      while (pos < bytes.length && bytes[pos] !== 0xff) {
        pos = skipCborItem(bytes, pos);
        pos = skipCborItem(bytes, pos);
      }
      if (pos >= bytes.length) throw new WalletError('INVALID_TX', 'Unterminated indefinite CBOR map.');
      return pos + 1;
    }
    let pos = h.headerEnd;
    for (let i = 0n; i < h.arg; i++) {
      pos = skipCborItem(bytes, pos);
      pos = skipCborItem(bytes, pos);
    }
    return pos;
  }
  if (h.major === 6) {
    if (h.arg === null) throw new WalletError('INVALID_TX', 'Indefinite CBOR tag is invalid.');
    return skipCborItem(bytes, h.headerEnd);
  }
  if (h.ai === 31) {
    throw new WalletError('INVALID_TX', 'Unexpected CBOR break byte.');
  }
  return h.headerEnd;
}

function parseWitnessSetCborMap(bytes: Uint8Array, label: string): Map<number, Uint8Array> {
  const h = readCborHeader(bytes, 0);
  if (h.major !== 5) {
    throw new WalletError('INVALID_SIGNATURE_RESPONSE', `${label} must be a CBOR witness-set map.`);
  }
  const entries = new Map<number, Uint8Array>();
  let pos = h.headerEnd;
  const readPair = () => {
    const kh = readCborHeader(bytes, pos);
    if (kh.major !== 0 || kh.arg === null) {
      throw new WalletError('INVALID_SIGNATURE_RESPONSE', `${label} keys must be unsigned CBOR integers.`);
    }
    pos = kh.headerEnd;
    const valStart = pos;
    pos = skipCborItem(bytes, pos);
    entries.set(Number(kh.arg), bytes.subarray(valStart, pos));
  };
  if (h.arg === null) {
    while (pos < bytes.length && bytes[pos] !== 0xff) {
      readPair();
    }
    if (pos >= bytes.length) throw new WalletError('INVALID_SIGNATURE_RESPONSE', `Unterminated ${label}.`);
    pos += 1;
  } else {
    for (let i = 0n; i < h.arg; i++) {
      readPair();
    }
  }
  if (pos !== bytes.length) {
    throw new WalletError('INVALID_SIGNATURE_RESPONSE', `Trailing bytes in ${label}.`);
  }
  return entries;
}

function encodeCborSmallHeader(major: 0 | 5, count: number): Uint8Array {
  const base = major << 5;
  if (count < 24) return new Uint8Array([base | count]);
  if (count < 256) return new Uint8Array([base | 24, count]);
  return new Uint8Array([base | 25, (count >> 8) & 0xff, count & 0xff]);
}

function concatUint8Arrays(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Merges a CIP-30 `signTx` CBOR `transaction_witness_set` map into a 4-element unsigned Cardano
 * transaction `[body, witness_set, is_valid, auxiliary_data]` without re-encoding `body` (so the
 * Blake2b-256 transaction ID stays byte-identical) while preserving any Plutus V3 scripts and
 * redeemers already present in `unsigned_tx`.
 */
export function assembleSignedTransactionCbor(
  unsignedTxHex: string,
  witnessSetHex: string,
): string {
  const txBytes = decodeEvenHex(unsignedTxHex, 'Unsigned transaction');
  const top = readCborHeader(txBytes, 0);
  if (top.major !== 4 || top.arg !== 4n) {
    throw new WalletError(
      'INVALID_TX',
      'Unsigned transaction must be a 4-element Cardano Transaction CBOR array.',
    );
  }
  const bodyStart = top.headerEnd;
  const bodyEnd = skipCborItem(txBytes, bodyStart);
  const wsStart = bodyEnd;
  const wsEnd = skipCborItem(txBytes, wsStart);
  const isValidStart = wsEnd;
  const isValidEnd = skipCborItem(txBytes, isValidStart);
  const auxStart = isValidEnd;
  const auxEnd = skipCborItem(txBytes, auxStart);
  if (auxEnd !== txBytes.length) {
    throw new WalletError('INVALID_TX', 'Trailing bytes after 4-element Cardano Transaction CBOR.');
  }

  const baseWitnessMap = parseWitnessSetCborMap(
    txBytes.subarray(wsStart, wsEnd),
    'Unsigned transaction witness set',
  );
  const walletWitnessBytes = decodeEvenHex(witnessSetHex, 'CIP-30 witness set');
  const walletWitnessMap = parseWitnessSetCborMap(walletWitnessBytes, 'CIP-30 witness set');
  if (walletWitnessMap.size === 0) {
    throw new WalletError(
      'INVALID_SIGNATURE_RESPONSE',
      'CIP-30 signTx returned an empty transaction_witness_set.',
    );
  }

  const merged = new Map<number, Uint8Array>(baseWitnessMap);
  for (const [k, v] of walletWitnessMap.entries()) {
    merged.set(k, v);
  }

  const sortedKeys = Array.from(merged.keys()).sort((a, b) => a - b);
  const wsChunks: Uint8Array[] = [encodeCborSmallHeader(5, sortedKeys.length)];
  for (const key of sortedKeys) {
    wsChunks.push(encodeCborSmallHeader(0, key));
    wsChunks.push(merged.get(key)!);
  }

  const assembled = concatUint8Arrays([
    new Uint8Array([0x84]),
    txBytes.subarray(bodyStart, bodyEnd),
    concatUint8Arrays(wsChunks),
    txBytes.subarray(isValidStart, isValidEnd),
    txBytes.subarray(auxStart, auxEnd),
  ]);
  return encodeHex(assembled);
}

/**
 * Executes the Screen 3 T9.3 escrow prepare -> wallet `signTransaction` -> `POST /api/actions/execute` flow.
 * The wallet signs ONLY and NEVER submits on-chain (Blueprint §7).
 */
export async function runEscrowSignAndExecuteFlow(
  input: {
    readonly kind: 'lock' | 'release' | 'refund';
    readonly escrowId: string;
    readonly actionId: string;
    readonly ticket?: string;
    readonly preferredWallet?: SupportedWalletId;
  },
  deps: EscrowFlowDeps = {},
): Promise<EscrowFlowOutcome> {
  const doConnect = deps.connectWallet ?? ((w?: SupportedWalletId) => connectWallet(w));
  const doGetAddress = deps.getAddress ?? ((h: WalletHandle) => getAddress(h));
  const doSignTx =
    deps.signTransaction ??
    ((h: WalletHandle, cbor: string, opts?: { readonly partialSign?: boolean }) =>
      signTransaction(cbor, { handle: h, partialSign: opts?.partialSign ?? false }));
  const doPrepare =
    deps.prepareEscrow ??
    ((k: 'lock' | 'release' | 'refund', eid: string, aid: string) => postPrepareEscrow(k, eid, aid));
  const doExecute = deps.executeEscrow ?? ((req) => postExecuteEscrow(req));

  try {
    const trimmedActionId = input.actionId.trim();
    if (trimmedActionId.length === 0) {
      return {
        ok: false,
        errorCode: 'MISSING_ACTION_ID',
        errorMessage: 'Provide an evaluated action_id to prepare and sign the escrow transaction.',
      };
    }
    if (input.kind === 'lock' && (!input.ticket || input.ticket.trim().length === 0)) {
      return {
        ok: false,
        errorCode: 'TICKET_REQUIRED',
        errorMessage: 'ESCROW_LOCK execution requires the single-use approval ticket from Screen 2.',
      };
    }

    const prepared = await doPrepare(input.kind, input.escrowId.trim(), trimmedActionId);
    const handle = await doConnect(input.preferredWallet);
    const walletAddress = await doGetAddress(handle);

    // Wallet signs ONLY — never calls wallet.submitTx!
    // CIP-30 signTx returns a CBOR transaction_witness_set; merge it into unsigned_tx
    // so POST /api/actions/execute receives a complete 4-element Cardano Transaction CBOR.
    const witnessSetHex = await doSignTx(handle, prepared.unsigned_tx, {
      partialSign: input.kind !== 'lock',
    });
    const signedTxCborHex = assembleSignedTransactionCbor(prepared.unsigned_tx, witnessSetHex);

    const executed = await doExecute({
      action_id: trimmedActionId,
      ticket: input.kind === 'lock' ? input.ticket?.trim() : undefined,
      signed_tx: signedTxCborHex,
    });

    return {
      ok: true,
      walletAddress,
      prepared,
      executed,
    };
  } catch (err: unknown) {
    if (err instanceof ApiError) {
      return { ok: false, errorCode: err.code, errorMessage: err.message };
    }
    if (err instanceof WalletError) {
      return { ok: false, errorCode: err.code, errorMessage: err.message };
    }
    return {
      ok: false,
      errorCode: 'ESCROW_FLOW_FAILED',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

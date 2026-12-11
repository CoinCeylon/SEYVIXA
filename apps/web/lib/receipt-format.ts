// Receipt Document Formatting, BigInt Lovelace Math & Honest Midnight Derivation Helpers.
// Zero floating-point math for monetary values; every displayed value comes strictly from real data.

import type { ProcurementDetailResponse } from './api';
import type { ReceiptVerifyCheck, VerifyReceiptApiResponse } from './dv3-flows';

const HEX_64_RE = /^[0-9a-f]{64}$/i;
const LOVELACE_PER_ADA = 1_000_000n;
export const CARDANO_PREPROD_EXPLORER_TX_BASE = 'https://preprod.cardanoscan.io/transaction/';

/**
 * Converts integer lovelace (bigint, integer number, or digit string) to a formatted tADA string
 * using pure BigInt string math (never floats).
 * Examples:
 *   0n -> "0.00"
 *   10_000_000n -> "10.00"
 *   1234567890123456n -> "1,234,567,890.123456"
 */
export function formatLovelaceToAda(lovelace: bigint | number | string): string {
  let raw: bigint;
  if (typeof lovelace === 'bigint') {
    raw = lovelace;
  } else if (typeof lovelace === 'number') {
    if (!Number.isSafeInteger(lovelace)) {
      throw new RangeError('Lovelace number must be a safe integer');
    }
    raw = BigInt(lovelace);
  } else {
    const trimmed = lovelace.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new RangeError(`Invalid lovelace integer string: "${lovelace}"`);
    }
    raw = BigInt(trimmed);
  }

  const sign = raw < 0n ? '-' : '';
  const abs = raw < 0n ? -raw : raw;
  const whole = abs / LOVELACE_PER_ADA;
  const fracRaw = (abs % LOVELACE_PER_ADA).toString().padStart(6, '0');
  // Trim trailing zeros beyond 2 decimal places so 10_000_000n -> "10.00" and 10_123456n -> "10.123456"
  const fracTrimmed = fracRaw.replace(/0+$/, '');
  const frac = fracTrimmed.length < 2 ? fracRaw.slice(0, 2) : fracTrimmed;
  const wholeGrouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${wholeGrouped}.${frac}`;
}

/**
 * Truncates long identifiers/hashes in the middle with an ellipsis while keeping short values intact.
 */
export function middleTruncate(value: string, head = 8, tail = 8): string {
  const clean = value.trim();
  if (clean.length <= head + tail + 1) return clean;
  return `${clean.slice(0, head)}…${clean.slice(-tail)}`;
}

/**
 * Groups a 64-char hex fingerprint into readable 4-char blocks.
 */
export function groupFingerprintHex(hex: string): string {
  const clean = hex.trim().toLowerCase();
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

export interface VisualStripSegment {
  readonly index: number;
  readonly hexByte: string;
  readonly opacity: number;
  readonly heightPct: number;
  readonly isAccent: boolean;
}

/**
 * Deterministically maps a hex fingerprint into 16 small visual bar segments.
 * Purely a visual comparison aid — never replaces comparing the hex string.
 */
export function fingerprintToVisualStrip(hex: string): readonly VisualStripSegment[] {
  const clean = hex.trim().toLowerCase().replace(/[^0-9a-f]/g, '');
  if (clean.length < 32) return [];
  const segments: VisualStripSegment[] = [];
  for (let i = 0; i < 16; i += 1) {
    const byteHex = clean.slice(i * 4, i * 4 + 2) || '00';
    const val = Number.parseInt(byteHex, 16);
    const heightPct = 30 + Math.round((val / 255) * 70);
    const opacity = Number((0.35 + (val / 255) * 0.65).toFixed(2));
    segments.push({
      index: i,
      hexByte: byteHex,
      opacity,
      heightPct,
      isAccent: (val & 1) === 1,
    });
  }
  return segments;
}

/**
 * Returns a validated Cardano Preprod explorer URL for a 64-hex transaction hash, or null.
 */
export function buildPreprodTxExplorerUrl(txHash: string | null | undefined): string | null {
  if (!txHash) return null;
  const clean = txHash.trim().toLowerCase();
  if (!HEX_64_RE.test(clean)) return null;
  return `${CARDANO_PREPROD_EXPLORER_TX_BASE}${clean}`;
}

/**
 * Derives whether Midnight eligibility in this verification report is simulated / not independently verified.
 * Strictly data-driven (never hardcoded to Level 1). Defaults to true (fail-honest) unless an
 * independent Midnight proof verification is explicitly proven in the data.
 */
export function isMidnightSimulatedFromReport(report: VerifyReceiptApiResponse | null): boolean {
  if (!report) return true;
  const note = (report.midnight_note ?? '').toLowerCase();
  const check6 = report.checks.find((c) => c.check === 6);
  const check6Msg = (check6?.message ?? '').toLowerCase();
  const recMidnight = (report.verification_receipt as { midnight?: { fallback_label?: string; result?: string } } | null)
    ?.midnight;
  const recFallback = (recMidnight?.fallback_label ?? '').toLowerCase();

  if (
    note.includes('simulated') ||
    note.includes('not implemented') ||
    note.includes('rests on seyvixa') ||
    check6Msg.includes('simulated') ||
    check6Msg.includes('not implemented') ||
    check6Msg.includes('rests on seyvixa') ||
    recFallback.includes('simulated')
  ) {
    return true;
  }
  // Fail-honest: only return false if explicitly verified independently on Midnight network
  return !(check6?.status === 'pass' && note.includes('independently verified on midnight'));
}

export type LedgerCheckBadge = 'PASS' | 'FAIL' | 'SIMULATED' | 'UNVERIFIED';

export interface LedgerCheckPresentation {
  readonly check: number;
  readonly title: string;
  readonly badge: LedgerCheckBadge;
  readonly plainExplanation: string;
  readonly technicalDetail: string;
  readonly isMidnightSimulated: boolean;
}

const CHECK_TITLES: Readonly<Record<number, string>> = {
  1: 'Receipt signature',
  2: 'Owner approval',
  3: 'Escrow lock (Cardano)',
  4: 'Action commitment',
  5: 'Release payment',
  6: 'Midnight eligibility',
};

const CHECK_PLAIN_PASS: Readonly<Record<number, string>> = {
  1: 'Signed by the pinned SEYVIXA Ed25519 key with a valid receipt.v0 schema.',
  2: 'Owner wallet signature (CIP-30 COSE_Sign1) matches the escrow buyer key.',
  3: 'Lock transaction is confirmed on Cardano Preprod at the escrow script address.',
  4: 'Salted SHA-256 commitment matches the on-chain inline escrow datum.',
  5: 'Settlement transaction is confirmed on Cardano Preprod and pays the bound payee.',
  6: 'Midnight eligibility record is signed by SEYVIXA (independent proof check not implemented; issuer is simulated).',
};

const CHECK_PLAIN_FAIL: Readonly<Record<number, string>> = {
  1: 'Receipt signature or schema did not match the pinned signing key.',
  2: 'Owner wallet approval signature failed or did not match the buyer key.',
  3: 'Escrow lock transaction was not confirmed or did not match the expected script output.',
  4: 'Recomputed action commitment did not match the on-chain datum.',
  5: 'Settlement transaction was missing, invalid, or did not pay the required amount.',
  6: 'Midnight eligibility record failed verification.',
};

export function presentVerificationCheck(
  check: ReceiptVerifyCheck,
  midnightSimulated: boolean,
): LedgerCheckPresentation {
  const title = CHECK_TITLES[check.check] ?? check.name;
  const rawStatus = check.status.toLowerCase();

  // Rule 3: Check 6 MUST NEVER render as a plain green PASS when Midnight is simulated.
  if (check.check === 6 && midnightSimulated) {
    const isFail = rawStatus === 'fail';
    return {
      check: check.check,
      title,
      badge: isFail ? 'FAIL' : 'SIMULATED',
      plainExplanation: isFail
        ? CHECK_PLAIN_FAIL[6]
        : 'Rested on SEYVIXA’s signature only — independent Midnight ZK proof check is not implemented (simulated issuer).',
      technicalDetail: check.message,
      isMidnightSimulated: true,
    };
  }

  if (rawStatus === 'pass' || rawStatus.startsWith('pass (')) {
    return {
      check: check.check,
      title,
      badge: 'PASS',
      plainExplanation: CHECK_PLAIN_PASS[check.check] ?? check.message,
      technicalDetail: check.message,
      isMidnightSimulated: false,
    };
  }
  if (rawStatus === 'fail') {
    return {
      check: check.check,
      title,
      badge: 'FAIL',
      plainExplanation: CHECK_PLAIN_FAIL[check.check] ?? 'Verification check failed.',
      technicalDetail: check.message,
      isMidnightSimulated: false,
    };
  }
  return {
    check: check.check,
    title,
    badge: 'UNVERIFIED',
    plainExplanation: 'Could not be confirmed yet (chain indexer unreachable or awaiting confirmation depth).',
    technicalDetail: check.message,
    isMidnightSimulated: false,
  };
}

export interface ReceiptDocumentData {
  readonly receiptId: string;
  readonly procurementId: string | null;
  readonly createdAt: string | null;
  readonly network: string | null;
  readonly outcome: string | null;
  readonly lockedAdaFormatted: string | null;
  readonly lockedLovelaceRaw: string | null;
  readonly simulatedLkrBudget: string | null;
  readonly lockTxId: string | null;
  readonly releaseTxId: string | null;
  readonly refundTxId: string | null;
  readonly escrowUtxoRef: string | null;
  readonly keyId: string | null;
}

/**
 * Extracts ONLY real fields present in the verification receipt or procurement detail.
 * Missing fields remain null and are omitted in the UI (zero invented values).
 */
export function extractReceiptDocumentData(
  receiptId: string,
  detail: ProcurementDetailResponse | null | undefined,
  report: VerifyReceiptApiResponse | null,
): ReceiptDocumentData {
  const vr = (report?.verification_receipt ?? null) as {
    created_at?: unknown;
    kid?: unknown;
    procurement_id?: unknown;
    chain?: {
      network?: unknown;
      escrow_utxo_ref?: unknown;
      lock_tx_id?: unknown;
      locked_lovelace?: unknown;
      outcome?: unknown;
      release_tx_id?: unknown;
      refund_tx_id?: unknown;
    };
  } | null;

  const chain = vr?.chain;
  const settlements = detail?.settlements ?? [];
  const lockSettlement = settlements.find((s) => s.kind === 'ESCROW_LOCK');
  const releaseSettlement = settlements.find((s) => s.kind === 'ESCROW_RELEASE');
  const refundSettlement = settlements.find((s) => s.kind === 'ESCROW_REFUND');

  let lockedAdaFormatted: string | null = null;
  let lockedLovelaceRaw: string | null = null;
  if (
    typeof chain?.locked_lovelace === 'number' ||
    typeof chain?.locked_lovelace === 'string' ||
    typeof chain?.locked_lovelace === 'bigint'
  ) {
    try {
      lockedAdaFormatted = formatLovelaceToAda(chain.locked_lovelace as bigint | number | string);
      lockedLovelaceRaw = String(chain.locked_lovelace);
    } catch {
      lockedAdaFormatted = null;
    }
  }

  const simulatedLkrBudget =
    detail?.procurement?.budget !== undefined && detail.procurement.budget !== null
      ? String(detail.procurement.budget)
      : null;

  return {
    receiptId,
    procurementId:
      typeof vr?.procurement_id === 'string'
        ? vr.procurement_id
        : detail?.procurement?.id ?? null,
    createdAt: typeof vr?.created_at === 'string' ? vr.created_at : null,
    network:
      typeof chain?.network === 'string'
        ? chain.network
        : lockSettlement?.network ?? null,
    outcome: typeof chain?.outcome === 'string' ? chain.outcome : null,
    lockedAdaFormatted,
    lockedLovelaceRaw,
    simulatedLkrBudget,
    lockTxId:
      typeof chain?.lock_tx_id === 'string'
        ? chain.lock_tx_id
        : lockSettlement?.tx_hash ?? null,
    releaseTxId:
      typeof chain?.release_tx_id === 'string'
        ? chain.release_tx_id
        : releaseSettlement?.tx_hash ?? null,
    refundTxId:
      typeof chain?.refund_tx_id === 'string'
        ? chain.refund_tx_id
        : refundSettlement?.tx_hash ?? null,
    escrowUtxoRef:
      typeof chain?.escrow_utxo_ref === 'string'
        ? chain.escrow_utxo_ref
        : lockSettlement?.escrow_utxo_ref ?? null,
    keyId: typeof vr?.kid === 'string' ? vr.kid : null,
  };
}

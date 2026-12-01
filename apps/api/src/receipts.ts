// DV2 — Receipt generator (`generateReceipt`, T8.1) and server verification wrapper
// (`verifyStoredReceipt` for `GET /api/receipts/:id/verify`, T8.6).
// Blueprint Section 6.5, Section 6.8, Section 7, Section 11, Section 13; decisions D26, D27, D37, D40, D41.
//
// Security & honest prototype boundaries:
// - Signs with the server-held Ed25519 receipt private key (`RECEIPT_SIGNING_PRIVATE_KEY` in `.env`, D40).
//   Never logs or exposes the private key; never embeds a public key in any receipt (`kid` only).
// - Produces `full` (owner/auditor under agreement) and `verification` (privacy-minimised: zero business
//   details, zero `approved_action`, zero resource/agent names) views matching `schemas/receipt.v0.schema.json`.
// - Validates every generated receipt against `validateReceiptV0` before storing or returning it.
// - `GET /api/receipts/:id/verify` wraps `@seyvixa/verifier/verify` with the server's configured trusted
//   fingerprint; independent verification remains the standalone CLI (`tools/verifier`).

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign as cryptoSign,
  type KeyObject,
} from "node:crypto";
import { actionPayloadSchema, canonicalize, sha256Hex } from "@seyvixa/shared";
import { cst } from "@meshsdk/core";
import { tadaToLovelace } from "@seyvixa/chain";
import {
  MIDNIGHT_HONEST_NOTE,
  isValidFingerprint,
  verifyReceipt,
  type VerificationReport,
  type VerifyReceiptDeps,
} from "@seyvixa/verifier/verify";
import { validateReceiptV0 } from "../../../schemas/validate-receipt-v0.mjs";
import type { Queryable } from "./agent-auth.ts";
import {
  findLatestOwnedReceiptByView,
  getOwnedReceipt,
  insertSignedReceipt,
  loadReceiptGenerationRows,
} from "./owner-scope.ts";

/** Published SEYVIXA TrustOS receipt-signing public key SHA-256 fingerprint (T8.2, D40). */
export const PUBLISHED_RECEIPT_FINGERPRINT =
  "3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba";

const ED25519_SPKI_PREFIX_HEX = "302a300506032b6570032100";
/** Standard RFC 8152 / CIP-8 COSE_Key prefix `{ 1: 1 (OKP), 3: -8 (EdDSA), -1: 6 (Ed25519), -2: h'<32B>' }`. */
const COSE_KEY_ED25519_PREFIX = "a4010103272006215820";
const NIL_CHALLENGE_UUID = "00000000-0000-4000-8000-000000000000";
export const SIMULATED_MIDNIGHT_FALLBACK_LABEL =
  "Midnight toolchain demo (example contract). Supplier eligibility is simulated.";

const HEX_32_BYTES_RE = /^[0-9a-f]{64}$/;
const HEX_28_BYTES_RE = /^[0-9a-f]{56}$/;
const EVEN_LOWER_HEX_RE = /^([0-9a-f]{2})+$/;
const UTXO_REF_RE = /^[0-9a-f]{64}#(0|[1-9][0-9]*)$/;

export type ReceiptView = "full" | "verification";

export type ReceiptGenerationErrorCode =
  | "NOT_FOUND"
  | "RECEIPT_PREREQUISITES_MISSING"
  | "SIGNING_KEY_INVALID"
  | "SCHEMA_VALIDATION_FAILED";

export class ReceiptGenerationError extends Error {
  readonly code: ReceiptGenerationErrorCode;

  constructor(code: ReceiptGenerationErrorCode, message: string) {
    super(message);
    this.name = "ReceiptGenerationError";
    this.code = code;
  }
}

export interface GenerateReceiptDeps {
  /** Base64url PKCS#8 DER Ed25519 private key (defaults to `process.env.RECEIPT_SIGNING_PRIVATE_KEY`). */
  readonly receiptSigningPrivateKey?: string;
  /** Expected 64-hex SHA-256 fingerprint of the signing key (defaults to `PUBLISHED_RECEIPT_FINGERPRINT`). */
  readonly expectedFingerprint?: string;
  /** Optional clock override for deterministic tests (defaults to `new Date()`). */
  readonly now?: () => Date;
  /** Optional receipt UUID generator override for deterministic tests (defaults to `randomUUID`). */
  readonly createReceiptId?: () => string;
}

export interface ReceiptVerifyRouteDeps {
  /** Server's configured trusted receipt-key fingerprint (64 lowercase hex chars). */
  readonly trustedFingerprint?: string;
  /** Optional verifier dependency overrides (e.g. injectable `chainReader` or `publicKeyDoc` in tests). */
  readonly verifyDeps?: VerifyReceiptDeps;
}

function loadSigningKeyAndKid(
  pkcs8Base64Url: string | undefined,
  expectedFingerprint: string,
): { privateKey: KeyObject; kid: string; fingerprint: string } {
  if (typeof pkcs8Base64Url !== "string" || pkcs8Base64Url.trim().length === 0) {
    throw new ReceiptGenerationError(
      "SIGNING_KEY_INVALID",
      "Receipt signing key is not configured.",
    );
  }
  if (!isValidFingerprint(expectedFingerprint)) {
    throw new ReceiptGenerationError(
      "SIGNING_KEY_INVALID",
      "Configured receipt key fingerprint is invalid.",
    );
  }

  let privateKey: KeyObject;
  let rawPublicKey: Buffer;
  try {
    const der = Buffer.from(pkcs8Base64Url.trim(), "base64url");
    privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
    if (privateKey.asymmetricKeyType !== "ed25519") {
      throw new Error("Key is not Ed25519.");
    }
    const pubKey = createPublicKey(privateKey);
    const spki = pubKey.export({ type: "spki", format: "der" });
    if (
      spki.length !== 44 ||
      spki.subarray(0, 12).toString("hex") !== ED25519_SPKI_PREFIX_HEX
    ) {
      throw new Error("Unexpected Ed25519 SPKI shape.");
    }
    rawPublicKey = spki.subarray(12);
  } catch {
    // Drop underlying error so key material can never leak in error messages.
    throw new ReceiptGenerationError(
      "SIGNING_KEY_INVALID",
      "Receipt signing private key could not be parsed as PKCS#8 Ed25519.",
    );
  }

  const fingerprint = createHash("sha256").update(rawPublicKey).digest("hex");
  if (fingerprint !== expectedFingerprint) {
    throw new ReceiptGenerationError(
      "SIGNING_KEY_INVALID",
      "Receipt signing key fingerprint does not match expected public fingerprint.",
    );
  }

  return { privateKey, fingerprint, kid: fingerprint.slice(0, 16) };
}

/**
 * Generates, signs, validates (`receipt.v0.schema.json`), and stores a verifiable receipt
 * (`"full"` or `"verification"` view) for an owner's procurement (T8.1, Blueprint §6.8).
 *
 * Carries `kid` only — never embeds a public key or secret.
 * The `verification` view omits `approved_action` (Group 6 business details) and omits
 * `decisions` / `resource` / `agent` names from `policy_summary` (Group 5).
 */
export async function generateReceipt(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  view: ReceiptView,
  deps: GenerateReceiptDeps = {},
): Promise<Record<string, unknown>> {
  const expectedFingerprint = deps.expectedFingerprint ?? PUBLISHED_RECEIPT_FINGERPRINT;
  const rawPrivateKey = deps.receiptSigningPrivateKey ?? process.env.RECEIPT_SIGNING_PRIVATE_KEY;
  const { privateKey, kid } = loadSigningKeyAndKid(rawPrivateKey, expectedFingerprint);

  const normalizedProcurementId = procurementId.toLowerCase();
  const rows = await loadReceiptGenerationRows(db, ownerId, normalizedProcurementId);
  if (rows === null) {
    throw new ReceiptGenerationError("NOT_FOUND", "Procurement not found.");
  }

  if (
    rows.lock_action === null ||
    rows.approval === null ||
    rows.lock_chain_tx === null ||
    rows.payment_pubkey === null ||
    rows.payment_key_hash === null
  ) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Procurement does not yet have a succeeded lock action, owner approval, registered wallet, and chain lock record.",
    );
  }

  const lockAct = rows.lock_action;
  if (
    lockAct.commitment_salt === null ||
    !HEX_32_BYTES_RE.test(lockAct.commitment_salt) ||
    !HEX_32_BYTES_RE.test(lockAct.action_hash) ||
    sha256Hex(lockAct.canonical_payload) !== lockAct.action_hash
  ) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored lock action has missing salt or mismatched canonical payload hash.",
    );
  }

  let parsedPayloadJson: unknown;
  try {
    parsedPayloadJson = JSON.parse(lockAct.canonical_payload);
  } catch {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored lock action canonical_payload is not valid JSON.",
    );
  }
  const payloadParsed = actionPayloadSchema.safeParse(parsedPayloadJson);
  if (!payloadParsed.success) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored lock action payload failed schema validation.",
    );
  }
  const approvedAction = payloadParsed.data;
  if (
    approvedAction.procurement_id.toLowerCase() !== normalizedProcurementId ||
    approvedAction.owner_id.toLowerCase() !== ownerId.toLowerCase()
  ) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored lock payload procurement_id or owner_id does not match procurement owner.",
    );
  }
  if (rows.approval.nonce !== approvedAction.nonce) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored approval nonce does not match stored action payload nonce.",
    );
  }

  const ownerPubKeyHex = rows.payment_pubkey.toLowerCase();
  const ownerKeyHashHex = rows.payment_key_hash.toLowerCase();
  if (!HEX_32_BYTES_RE.test(ownerPubKeyHex) || !HEX_28_BYTES_RE.test(ownerKeyHashHex)) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Registered owner key or key hash is malformed.",
    );
  }
  const derivedOwnerKeyHash = String(
    cst.blake2b.hash(Buffer.from(ownerPubKeyHex, "hex"), 28),
  ).toLowerCase();
  if (derivedOwnerKeyHash !== ownerKeyHashHex) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Registered payment_pubkey does not hash to registered payment_key_hash.",
    );
  }

  const approvalSigHex = rows.approval.signature.toLowerCase();
  if (!EVEN_LOWER_HEX_RE.test(approvalSigHex)) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored approval signature is not lowercase even-length hex.",
    );
  }
  const coseKeyHex = `${COSE_KEY_ED25519_PREFIX}${ownerPubKeyHex}`;

  const lockTxHash = rows.lock_chain_tx.tx_hash.toLowerCase();
  const escrowUtxoRef = rows.lock_chain_tx.escrow_utxo_ref?.toLowerCase() ?? "";
  if (
    !HEX_32_BYTES_RE.test(lockTxHash) ||
    !UTXO_REF_RE.test(escrowUtxoRef) ||
    !escrowUtxoRef.startsWith(`${lockTxHash}#`)
  ) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Stored chain_transactions lock record has invalid tx_hash or escrow_utxo_ref.",
    );
  }

  const lockedLovelaceBig = tadaToLovelace(approvedAction.escrow_amount_tada);
  const lockedLovelace = Number(lockedLovelaceBig);
  if (!Number.isSafeInteger(lockedLovelace) || lockedLovelace < 1) {
    throw new ReceiptGenerationError(
      "RECEIPT_PREREQUISITES_MISSING",
      "Locked lovelace amount is outside safe integer range.",
    );
  }

  let outcome: "locked" | "released" | "refunded" = "locked";
  let releaseTxId: string | undefined;
  let refundTxId: string | undefined;
  if (rows.settlement_action !== null) {
    const settleRef = rows.settlement_action.external_ref?.toLowerCase() ?? "";
    const settleChainHash = rows.settlement_chain_tx?.tx_hash.toLowerCase() ?? "";
    if (!HEX_32_BYTES_RE.test(settleRef) || settleChainHash !== settleRef) {
      throw new ReceiptGenerationError(
        "RECEIPT_PREREQUISITES_MISSING",
        "Succeeded settlement action is missing a matching chain_transactions record.",
      );
    }
    if (rows.settlement_action.action_type === "ESCROW_RELEASE") {
      outcome = "released";
      releaseTxId = settleChainHash;
    } else {
      outcome = "refunded";
      refundTxId = settleChainHash;
    }
  }

  const chainEvidence: Record<string, unknown> = {
    network: "preprod",
    script_address: approvedAction.escrow_script_address,
    escrow_utxo_ref: escrowUtxoRef,
    lock_tx_id: lockTxHash,
    locked_lovelace: lockedLovelace,
    outcome,
    ...(releaseTxId !== undefined ? { release_tx_id: releaseTxId } : {}),
    ...(refundTxId !== undefined ? { refund_tx_id: refundTxId } : {}),
  };

  // Midnight evidence (honest boundary: simulated issuer / spike level unless wired)
  const midnightEvidence: Record<string, unknown> =
    rows.midnight !== null
      ? {
          supplier_id: (rows.midnight.supplier_id ?? approvedAction.supplier_id).toLowerCase(),
          challenge_id: rows.midnight.challenge_id.toLowerCase(),
          verification_reference: rows.midnight.tx_hash ?? `challenge:${rows.midnight.challenge_id.toLowerCase()}`,
          result: rows.midnight.used_at !== null ? "VALID" : "PENDING",
          fallback_label: SIMULATED_MIDNIGHT_FALLBACK_LABEL,
        }
      : {
          supplier_id: approvedAction.supplier_id.toLowerCase(),
          challenge_id: NIL_CHALLENGE_UUID,
          verification_reference: "midnight-not-wired",
          result: "SIMULATED_UNVERIFIED",
          fallback_label: SIMULATED_MIDNIGHT_FALLBACK_LABEL,
        };

  // Policy summary: full view carries decisions; verification view carries counts + reason_codes ONLY.
  let policySummary: Record<string, unknown>;
  if (view === "full") {
    policySummary = {
      decisions: rows.policy_events.map((ev) => ({
        agent: ev.agent_name ?? "owner",
        action_type: ev.action,
        decision: ev.decision,
        resource: ev.resource,
        reason_code: ev.reason_code,
      })),
    };
  } else {
    let allow = 0;
    let deny = 0;
    let approvalRequired = 0;
    const reasonSet = new Set<string>();
    for (const ev of rows.policy_events) {
      if (ev.decision === "ALLOW") allow += 1;
      else if (ev.decision === "DENY") deny += 1;
      else if (ev.decision === "APPROVAL_REQUIRED") approvalRequired += 1;
      reasonSet.add(ev.reason_code);
    }
    policySummary = {
      counts: {
        allow,
        deny,
        approval_required: approvalRequired,
      },
      reason_codes: [...reasonSet],
    };
  }

  const now = (deps.now ?? (() => new Date()))();
  const receiptId = (deps.createReceiptId ?? randomUUID)().toLowerCase();

  const unsignedReceipt: Record<string, unknown> = {
    schema_version: "receipt.v0",
    view,
    receipt_id: receiptId,
    created_at: now.toISOString(),
    kid,
    procurement_id: normalizedProcurementId,
    ...(view === "full" ? { approved_action: approvedAction } : {}),
    action_hash: lockAct.action_hash,
    approval: {
      nonce: rows.approval.nonce,
      expires_at: approvedAction.expiry,
      owner_key_hash: ownerKeyHashHex,
      signature: approvalSigHex,
      key: coseKeyHex,
    },
    commitment_salt: lockAct.commitment_salt,
    chain: chainEvidence,
    midnight: midnightEvidence,
    policy_summary: policySummary,
  };

  // Sign exact canonical UTF-8 bytes (D26, Blueprint §6.8)
  const canonicalPayload = canonicalize(unsignedReceipt);
  const signatureHex = cryptoSign(
    null,
    Buffer.from(canonicalPayload, "utf8"),
    privateKey,
  ).toString("hex");

  const signedReceipt: Record<string, unknown> = {
    ...unsignedReceipt,
    signature: signatureHex,
  };

  // Fail closed if generated receipt does not pass schemas/receipt.v0.schema.json
  const validation = validateReceiptV0(signedReceipt);
  if (!validation.valid) {
    throw new ReceiptGenerationError(
      "SCHEMA_VALIDATION_FAILED",
      `Generated receipt failed schema validation: ${validation.errors[0] ?? "invalid"}`,
    );
  }

  const stored = await insertSignedReceipt(db, {
    id: receiptId,
    ownerId,
    procurementId: normalizedProcurementId,
    view,
    canonicalPayload,
    signature: signatureHex,
    keyId: kid,
    createdAt: now,
  });
  if (!stored) {
    throw new ReceiptGenerationError("NOT_FOUND", "Procurement not found.");
  }

  return signedReceipt;
}

export interface EnsureSettlementReceiptsResult {
  readonly verification: { readonly receipt_id: string; readonly created: boolean };
  readonly full: { readonly receipt_id: string; readonly created: boolean };
}

/**
 * Idempotently ensures both `"verification"` and `"full"` signed receipts exist for a settled
 * procurement (Blueprint §6.8, T8.1). Re-running on reconciliation retries or server restarts
 * reuses the existing stored rows without creating duplicates.
 */
export async function ensureSettlementReceipts(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  deps: GenerateReceiptDeps = {},
): Promise<EnsureSettlementReceiptsResult> {
  const normalizedProcurementId = procurementId.toLowerCase();

  const ensureOne = async (
    view: ReceiptView,
  ): Promise<{ readonly receipt_id: string; readonly created: boolean }> => {
    const existing = await findLatestOwnedReceiptByView(db, ownerId, normalizedProcurementId, view);
    if (existing !== null) {
      return { receipt_id: existing.id, created: false };
    }
    const generated = await generateReceipt(db, ownerId, normalizedProcurementId, view, deps);
    return { receipt_id: String(generated.receipt_id), created: true };
  };

  const verification = await ensureOne("verification");
  const full = await ensureOne("full");
  return { verification, full };
}

export interface VerificationCheckBreakdown {
  /** Checks 1–2: offline cryptographic checks (pinned Ed25519 receipt signature + CIP-30 COSE_Sign1 owner approval). */
  readonly offline_checks: VerificationReport["checks"];
  /** Checks 3–5: online Cardano Preprod blockchain checks (lock UTxO/datum, salted commitment, settlement spend). */
  readonly online_chain_checks: VerificationReport["checks"];
  /** Check 6: Midnight eligibility reference (honest level label). */
  readonly midnight_checks: VerificationReport["checks"];
}

export type VerifyStoredReceiptResult =
  | {
      readonly ok: true;
      readonly receipt_id: string;
      readonly report: VerificationReport;
      /** Signed privacy-minimised verification receipt JSON (never populated for `full` view). */
      readonly verification_receipt: Record<string, unknown> | null;
      readonly verification_breakdown: VerificationCheckBreakdown;
    }
  | { readonly ok: false; readonly status: 404; readonly error: "NOT_FOUND" }
  | { readonly ok: false; readonly status: 500; readonly error: "INTERNAL_ERROR" };

function splitVerificationChecks(checks: VerificationReport["checks"]): VerificationCheckBreakdown {
  return {
    offline_checks: checks.filter((c) => c.check === 1 || c.check === 2),
    online_chain_checks: checks.filter((c) => c.check >= 3 && c.check <= 5),
    midnight_checks: checks.filter((c) => c.check === 6),
  };
}

/**
 * Loads an owner-scoped stored receipt (`receipts` joined with `procurements.owner_id`, D27)
 * and runs `@seyvixa/verifier/verify` using the server's configured trusted fingerprint (T8.6).
 */
export async function verifyStoredReceipt(
  db: Queryable,
  ownerId: string,
  receiptId: string,
  deps: ReceiptVerifyRouteDeps = {},
): Promise<VerifyStoredReceiptResult> {
  const configuredFingerprint =
    deps.trustedFingerprint ??
    process.env.RECEIPT_TRUSTED_FINGERPRINT ??
    PUBLISHED_RECEIPT_FINGERPRINT;
  if (!isValidFingerprint(configuredFingerprint)) {
    return { ok: false, status: 500, error: "INTERNAL_ERROR" };
  }

  const row = await getOwnedReceipt(db, ownerId, receiptId.toLowerCase());
  if (row === null) {
    return { ok: false, status: 404, error: "NOT_FOUND" };
  }

  let payloadObj: unknown;
  try {
    payloadObj = JSON.parse(row.payload);
  } catch {
    return { ok: false, status: 500, error: "INTERNAL_ERROR" };
  }
  if (payloadObj === null || typeof payloadObj !== "object" || Array.isArray(payloadObj)) {
    return { ok: false, status: 500, error: "INTERNAL_ERROR" };
  }

  const parsedRecord = payloadObj as Record<string, unknown>;
  if (
    row.key_id !== parsedRecord.kid ||
    row.view !== parsedRecord.view ||
    row.procurement_id.toLowerCase() !== String(parsedRecord.procurement_id ?? "").toLowerCase()
  ) {
    const view: "full" | "verification" | "unknown" =
      parsedRecord.view === "full" || parsedRecord.view === "verification" ? parsedRecord.view : "unknown";
    const report: VerificationReport = {
      verdict: "REJECTED",
      view,
      fallbackLabel: null,
      midnightNote: MIDNIGHT_HONEST_NOTE,
      checks: [
        {
          check: 1,
          name: "Trusted key, schema & receipt signature",
          status: "fail",
          message: "Stored receipt row metadata (key_id, view, or procurement_id) does not match signed payload.",
        },
      ],
    };
    return {
      ok: true,
      receipt_id: row.id,
      report,
      verification_receipt: null,
      verification_breakdown: splitVerificationChecks(report.checks),
    };
  }

  const receiptObj: Record<string, unknown> = {
    ...parsedRecord,
    signature: row.signature,
  };

  const report = await verifyReceipt(receiptObj, configuredFingerprint, deps.verifyDeps);
  return {
    ok: true,
    receipt_id: row.id,
    report,
    verification_receipt: row.view === "verification" ? receiptObj : null,
    verification_breakdown: splitVerificationChecks(report.checks),
  };
}

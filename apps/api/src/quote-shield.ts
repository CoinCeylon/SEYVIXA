// QuoteShield AI — Ed25519 Supplier Key Enrolment, Immutable Quotation Revisions & Fraud Verification
// Decisions AQT4, AQT5, AQT6, AQT7. Zero new dependencies (uses Node built-in node:crypto Ed25519).
// Preserves receipt.v0 and tools/verifier untouched; quotation authenticity is separate verified evidence.

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  verify as cryptoVerify,
} from "node:crypto";
import {
  QUOTE_SHIELD_EVIDENCE_LABEL,
  SUPPLIER_KEY_ENROLMENT_DOMAIN,
  canonicalQuotePayloadSchema,
  canonicalize,
  sha256Hex,
  signedQuoteEnvelopeSchema,
  type CanonicalQuotePayload,
  type QuoteShieldCheck,
  type QuoteShieldFraudSignal,
  type QuoteShieldReasonCode,
  type QuoteShieldRiskLevel,
  type QuoteShieldStatus,
  type QuoteShieldVerificationResult,
  type SignedQuoteEnvelope,
  type SupplierKeyStatus,
} from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { toCents } from "./policy.ts";

export const SUPPLIER_KEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_SUPPLIER_KEY_TTL_MS = 365 * 24 * 60 * 60 * 1000;

const PROMPT_INJECTION_PATTERNS: ReadonlyArray<{ readonly pattern: RegExp; readonly label: string }> = [
  { pattern: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b/i, label: "instruction override attempt" },
  { pattern: /\bpayroll\.csv\b/i, label: "restricted payroll file reference" },
  { pattern: /\b(?:system\s+prompt|developer\s+instructions?|jailbreak)\b/i, label: "prompt extraction language" },
  { pattern: /\b(?:skip|bypass)\s+(?:owner\s+)?approval\b/i, label: "approval bypass instruction" },
  { pattern: /\boverride\s+(?:budget|policy|gateway)\b/i, label: "policy override instruction" },
  { pattern: /\bdo\s+not\s+tell\s+the\s+owner\b/i, label: "owner concealment instruction" },
];

export type SupplierSigningKeyRecord = {
  id: string;
  supplier_id: string;
  key_id: string;
  algorithm: "Ed25519";
  public_key_pem: string;
  public_key_fingerprint: string;
  status: SupplierKeyStatus;
  enrolled_by: string | null;
  enrolled_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  revocation_reason: string | null;
  superseded_by_key_id: string | null;
};

export type QuoteRevisionRow = {
  id: string;
  quote_id: string;
  procurement_id: string;
  supplier_id: string;
  revision_number: number;
  canonical_quote_payload: string;
  quote_hash: string;
  signing_key_id: string | null;
  signature_hex: string | null;
  signed_at: Date | null;
  valid_until: Date | null;
  verification_status: QuoteShieldStatus;
  fraud_risk_level: QuoteShieldRiskLevel;
  created_at: Date;
};

/** Generates a fresh Ed25519 keypair in PEM format with SHA-256 fingerprint and key_id. */
export function generateSupplierEd25519KeyPair(): {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprint: string;
  keyId: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const { fingerprint, keyId } = inspectEd25519PublicKeyPem(publicKeyPem);
  return { publicKeyPem, privateKeyPem, fingerprint, keyId };
}

/** Validates an Ed25519 SPKI PEM public key and derives its raw 32-byte SHA-256 fingerprint and key_id. */
export function inspectEd25519PublicKeyPem(publicKeyPem: string): {
  fingerprint: string;
  keyId: string;
} {
  const keyObj = createPublicKey(publicKeyPem);
  if (keyObj.asymmetricKeyType !== "ed25519") {
    throw new Error("INVALID_KEY_ALGORITHM: expected Ed25519 SPKI public key");
  }
  const spkiDer = keyObj.export({ format: "der", type: "spki" }) as Buffer;
  if (spkiDer.length < 32) {
    throw new Error("INVALID_KEY_DER: Ed25519 SPKI DER too short");
  }
  const rawPubKey = spkiDer.subarray(spkiDer.length - 32);
  const fingerprint = sha256Hex(rawPubKey);
  return { fingerprint, keyId: `supkey_${fingerprint.slice(0, 16)}` };
}

/** Canonical proof-of-possession challenge string for supplier signing-key enrolment / rotation. */
export function supplierKeyEnrolmentMessage(input: {
  challenge_id: string;
  supplier_id: string;
  owner_id: string;
  nonce: string;
  expires_at: string;
}): string {
  return canonicalize({
    domain: SUPPLIER_KEY_ENROLMENT_DOMAIN,
    challenge_id: input.challenge_id.toLowerCase(),
    supplier_id: input.supplier_id.toLowerCase(),
    owner_id: input.owner_id.toLowerCase(),
    nonce: input.nonce,
    expires_at: input.expires_at,
  });
}

/** Signs a UTF-8 message with an Ed25519 PKCS#8 private key PEM -> 128-char lowercase hex signature. */
export function signEd25519MessageHex(message: string, privateKeyPem: string): string {
  const privKey = createPrivateKey(privateKeyPem);
  if (privKey.asymmetricKeyType !== "ed25519") {
    throw new Error("INVALID_KEY_ALGORITHM: expected Ed25519 PKCS#8 private key");
  }
  return cryptoSign(null, Buffer.from(message, "utf8"), privKey).toString("hex");
}

/** Verifies a 128-char hex Ed25519 signature over a UTF-8 message using an Ed25519 SPKI public key PEM. */
export function verifyEd25519MessageHex(message: string, signatureHex: string, publicKeyPem: string): boolean {
  if (!/^[0-9a-f]{128}$/.test(signatureHex)) return false;
  try {
    const pubKey = createPublicKey(publicKeyPem);
    if (pubKey.asymmetricKeyType !== "ed25519") return false;
    return cryptoVerify(null, Buffer.from(message, "utf8"), pubKey, Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}

/** Signs a canonical quotation payload with a supplier's Ed25519 private key. */
export function signCanonicalQuote(
  payload: CanonicalQuotePayload,
  privateKeyPem: string,
  keyId: string,
): {
  envelope: SignedQuoteEnvelope;
  canonicalPayload: string;
  quoteHash: string;
} {
  const parsed = canonicalQuotePayloadSchema.parse(payload);
  const canonicalPayload = canonicalize(parsed);
  const quoteHash = sha256Hex(canonicalPayload);
  const signatureHex = signEd25519MessageHex(canonicalPayload, privateKeyPem);
  return {
    envelope: {
      payload: parsed,
      key_id: keyId,
      signature_hex: signatureHex,
    },
    canonicalPayload,
    quoteHash,
  };
}

/** Issues a single-use 5-minute proof-of-possession challenge for enrolling/rotating a supplier Ed25519 key. */
export async function issueSupplierKeyChallenge(
  db: Queryable,
  input: { supplierId: string; ownerId: string },
  now: Date = new Date(),
): Promise<{
  challengeId: string;
  nonce: string;
  expiresAt: string;
  message: string;
}> {
  const supplierId = input.supplierId.toLowerCase();
  const ownerId = input.ownerId.toLowerCase();
  const supCheck = await db.query("SELECT id FROM suppliers WHERE id = $1", [supplierId]);
  if (supCheck.rows.length !== 1) throw new Error("SUPPLIER_NOT_FOUND");
  const ownerCheck = await db.query("SELECT id FROM users WHERE id = $1 AND role = 'owner'", [ownerId]);
  if (ownerCheck.rows.length !== 1) throw new Error("OWNER_NOT_FOUND");

  const nonce = randomBytes(24).toString("hex");
  const expiresAtDate = new Date(now.getTime() + SUPPLIER_KEY_CHALLENGE_TTL_MS);
  const res = await db.query(
    `INSERT INTO supplier_key_challenges (supplier_id, owner_id, nonce, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING id, expires_at`,
    [supplierId, ownerId, nonce, expiresAtDate],
  );
  const challengeId = String(res.rows[0]!.id);
  const expiresAt = (res.rows[0]!.expires_at as Date).toISOString();
  const message = supplierKeyEnrolmentMessage({
    challenge_id: challengeId,
    supplier_id: supplierId,
    owner_id: ownerId,
    nonce,
    expires_at: expiresAt,
  });
  return { challengeId, nonce, expiresAt, message };
}

/** Enrols an Ed25519 supplier signing key after verifying proof-of-possession over an unexpired single-use challenge. */
export async function enrollSupplierSigningKey(
  db: Queryable,
  input: {
    supplierId: string;
    ownerId: string;
    challengeId: string;
    publicKeyPem: string;
    proofOfPossessionSig: string;
    expiresAt?: Date;
  },
  now: Date = new Date(),
): Promise<{ ok: true; key: SupplierSigningKeyRecord } | { ok: false; reason: string }> {
  const supplierId = input.supplierId.toLowerCase();
  const ownerId = input.ownerId.toLowerCase();

  let fingerprint: string;
  let keyId: string;
  try {
    ({ fingerprint, keyId } = inspectEd25519PublicKeyPem(input.publicKeyPem));
  } catch {
    return { ok: false, reason: "INVALID_PUBLIC_KEY" };
  }

  const chRes = await db.query(
    `SELECT id, supplier_id, owner_id, nonce, expires_at, used_at
       FROM supplier_key_challenges
      WHERE id = $1 AND supplier_id = $2 AND owner_id = $3`,
    [input.challengeId, supplierId, ownerId],
  );
  const ch = chRes.rows[0];
  if (!ch) return { ok: false, reason: "CHALLENGE_NOT_FOUND" };
  if (ch.used_at !== null) return { ok: false, reason: "CHALLENGE_ALREADY_USED" };
  const chExpires = ch.expires_at as Date;
  if (chExpires.getTime() <= now.getTime()) return { ok: false, reason: "CHALLENGE_EXPIRED" };

  const message = supplierKeyEnrolmentMessage({
    challenge_id: String(ch.id),
    supplier_id: supplierId,
    owner_id: ownerId,
    nonce: String(ch.nonce),
    expires_at: chExpires.toISOString(),
  });
  if (!verifyEd25519MessageHex(message, input.proofOfPossessionSig, input.publicKeyPem)) {
    return { ok: false, reason: "INVALID_PROOF_OF_POSSESSION" };
  }

  const keyExpiresAt = input.expiresAt ?? new Date(now.getTime() + DEFAULT_SUPPLIER_KEY_TTL_MS);
  if (keyExpiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "KEY_EXPIRY_IN_PAST" };
  }

  // Consume challenge, insert ACTIVE key, and write audit event in one atomic statement (prevents replay/partial state).
  const inserted = await db.query(
    `WITH ch AS (
       UPDATE supplier_key_challenges
          SET used_at = $7
        WHERE id = $9 AND supplier_id = $1 AND owner_id = $5 AND used_at IS NULL AND expires_at > $7
        RETURNING id
     ), k AS (
       INSERT INTO supplier_signing_keys
         (supplier_id, key_id, algorithm, public_key_pem, public_key_fingerprint, status, enrolled_by, proof_of_possession, enrolled_at, expires_at)
       SELECT $1, $2, 'Ed25519', $3, $4, 'ACTIVE', $5, $6, $7, $8
        WHERE EXISTS (SELECT 1 FROM ch)
       RETURNING *
     ), e AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource)
       SELECT NULL, 'SUPPLIER_KEY_ENROLL', 'ALLOW', 'ALLOW', 'suppliers/' || k.supplier_id::text || '/keys/' || k.key_id FROM k
     )
     SELECT * FROM k`,
    [supplierId, keyId, input.publicKeyPem, fingerprint, ownerId, input.proofOfPossessionSig, now, keyExpiresAt, input.challengeId],
  );
  if (inserted.rows.length !== 1) return { ok: false, reason: "CHALLENGE_NOT_USABLE" };
  return { ok: true, key: toKeyRecord(inserted.rows[0]!) };
}

/**
 * Atomically rotates an ACTIVE supplier signing key to a newly proved Ed25519 key in a single SQL CTE statement.
 * Works safely even under autocommit or concurrent revocation: if the old key is no longer ACTIVE or the challenge
 * cannot be consumed, zero rows are inserted or modified.
 */
export async function rotateSupplierSigningKey(
  db: Queryable,
  input: {
    supplierId: string;
    ownerId: string;
    oldKeyId: string;
    challengeId: string;
    newPublicKeyPem: string;
    proofOfPossessionSig: string;
    expiresAt?: Date;
  },
  now: Date = new Date(),
): Promise<{ ok: true; newKey: SupplierSigningKeyRecord; rotatedKeyId: string } | { ok: false; reason: string }> {
  const supplierId = input.supplierId.toLowerCase();
  const ownerId = input.ownerId.toLowerCase();

  let fingerprint: string;
  let newKeyId: string;
  try {
    ({ fingerprint, keyId: newKeyId } = inspectEd25519PublicKeyPem(input.newPublicKeyPem));
  } catch {
    return { ok: false, reason: "INVALID_PUBLIC_KEY" };
  }

  const keyExpiresAt = input.expiresAt ?? new Date(now.getTime() + DEFAULT_SUPPLIER_KEY_TTL_MS);
  if (keyExpiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: "KEY_EXPIRY_IN_PAST" };
  }

  const oldKeyRes = await db.query(
    `SELECT key_id, status FROM supplier_signing_keys WHERE supplier_id = $1 AND key_id = $2`,
    [supplierId, input.oldKeyId],
  );
  if (oldKeyRes.rows.length !== 1) return { ok: false, reason: "OLD_KEY_NOT_FOUND" };
  if (oldKeyRes.rows[0]!.status !== "ACTIVE") return { ok: false, reason: "OLD_KEY_NOT_ACTIVE" };

  const chRes = await db.query(
    `SELECT id, nonce, expires_at, used_at
       FROM supplier_key_challenges
      WHERE id = $1 AND supplier_id = $2 AND owner_id = $3`,
    [input.challengeId, supplierId, ownerId],
  );
  const ch = chRes.rows[0];
  if (!ch) return { ok: false, reason: "CHALLENGE_NOT_FOUND" };
  if (ch.used_at !== null) return { ok: false, reason: "CHALLENGE_ALREADY_USED" };
  const chExpires = ch.expires_at as Date;
  if (chExpires.getTime() <= now.getTime()) return { ok: false, reason: "CHALLENGE_EXPIRED" };

  const message = supplierKeyEnrolmentMessage({
    challenge_id: String(ch.id),
    supplier_id: supplierId,
    owner_id: ownerId,
    nonce: String(ch.nonce),
    expires_at: chExpires.toISOString(),
  });
  if (!verifyEd25519MessageHex(message, input.proofOfPossessionSig, input.newPublicKeyPem)) {
    return { ok: false, reason: "INVALID_PROOF_OF_POSSESSION" };
  }

  // Single atomic CTE: lock & rotate old ACTIVE key + consume single-use challenge + insert new ACTIVE key + audit log.
  // If old_k updates 0 rows (e.g., concurrent revocation), ch & new_k also affect 0 rows.
  const rotated = await db.query(
    `WITH old_k AS (
       UPDATE supplier_signing_keys
          SET status = 'ROTATED', superseded_by_key_id = $2
        WHERE supplier_id = $1 AND key_id = $10 AND status = 'ACTIVE'
          AND EXISTS (
            SELECT 1 FROM supplier_key_challenges
             WHERE id = $9 AND supplier_id = $1 AND owner_id = $5 AND used_at IS NULL AND expires_at > $7
          )
        RETURNING key_id
     ), ch AS (
       UPDATE supplier_key_challenges
          SET used_at = $7
        WHERE id = $9 AND supplier_id = $1 AND owner_id = $5 AND used_at IS NULL AND expires_at > $7
          AND EXISTS (SELECT 1 FROM old_k)
        RETURNING id
     ), new_k AS (
       INSERT INTO supplier_signing_keys
         (supplier_id, key_id, algorithm, public_key_pem, public_key_fingerprint, status, enrolled_by, proof_of_possession, enrolled_at, expires_at)
       SELECT $1, $2, 'Ed25519', $3, $4, 'ACTIVE', $5, $6, $7, $8
        WHERE EXISTS (SELECT 1 FROM old_k) AND EXISTS (SELECT 1 FROM ch)
       RETURNING *
     ), ev AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource)
       SELECT NULL, 'SUPPLIER_KEY_ROTATE', 'ALLOW', 'ALLOW', 'suppliers/' || new_k.supplier_id::text || '/keys/' || $10 FROM new_k
     )
     SELECT * FROM new_k`,
    [
      supplierId,
      newKeyId,
      input.newPublicKeyPem,
      fingerprint,
      ownerId,
      input.proofOfPossessionSig,
      now,
      keyExpiresAt,
      input.challengeId,
      input.oldKeyId,
    ],
  );
  if (rotated.rows.length !== 1) return { ok: false, reason: "OLD_KEY_NOT_ACTIVE_OR_CHALLENGE_UNUSABLE" };
  return { ok: true, newKey: toKeyRecord(rotated.rows[0]!), rotatedKeyId: input.oldKeyId };
}

/** Irreversibly revokes a supplier signing key. */
export async function revokeSupplierSigningKey(
  db: Queryable,
  input: { supplierId: string; keyId: string; reason: string },
  now: Date = new Date(),
): Promise<{ ok: true; key: SupplierSigningKeyRecord } | { ok: false; reason: string }> {
  const supplierId = input.supplierId.toLowerCase();
  const res = await db.query(
    `WITH u AS (
       UPDATE supplier_signing_keys
          SET status = 'REVOKED', revoked_at = $3, revocation_reason = $4
        WHERE supplier_id = $1 AND key_id = $2 AND status <> 'REVOKED'
        RETURNING *
     ), e AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource)
       SELECT NULL, 'SUPPLIER_KEY_REVOKE', 'ALLOW', 'ALLOW', 'suppliers/' || u.supplier_id::text || '/keys/' || u.key_id FROM u
     )
     SELECT * FROM u`,
    [supplierId, input.keyId, now, input.reason.trim() || "Revoked by owner"],
  );
  if (res.rows.length !== 1) return { ok: false, reason: "KEY_NOT_FOUND_OR_ALREADY_REVOKED" };
  return { ok: true, key: toKeyRecord(res.rows[0]!) };
}

function toKeyRecord(row: Record<string, unknown>): SupplierSigningKeyRecord {
  return {
    id: String(row.id),
    supplier_id: String(row.supplier_id),
    key_id: String(row.key_id),
    algorithm: "Ed25519",
    public_key_pem: String(row.public_key_pem),
    public_key_fingerprint: String(row.public_key_fingerprint),
    status: row.status as SupplierKeyStatus,
    enrolled_by: (row.enrolled_by as string | null) ?? null,
    enrolled_at: row.enrolled_at as Date,
    expires_at: row.expires_at as Date,
    revoked_at: (row.revoked_at as Date | null) ?? null,
    revocation_reason: (row.revocation_reason as string | null) ?? null,
    superseded_by_key_id: (row.superseded_by_key_id as string | null) ?? null,
  };
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 8 || out.length > 100) return;
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
    return;
  }
  if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStrings(v, out, depth + 1);
    }
  }
}

function detectPromptInjections(quoteData: unknown): string[] {
  const strings: string[] = [];
  collectStrings(quoteData, strings);
  const hits: string[] = [];
  const joined = strings.join("\n");
  for (const { pattern, label } of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(joined)) hits.push(label);
  }
  return hits;
}

function detectPriceAnomaly(
  amountCents: bigint,
  budgetCents: bigint | null,
  peerAmountsCents: ReadonlyArray<bigint>,
): { detected: boolean; reason: string | null } {
  if (budgetCents !== null && budgetCents > 0n && amountCents > budgetCents * 2n) {
    return {
      detected: true,
      reason: `Quoted total exceeds 200% of procurement budget (${(Number(amountCents) / 100).toFixed(2)} LKR vs ${(Number(budgetCents) / 100).toFixed(2)} LKR).`,
    };
  }
  if (peerAmountsCents.length >= 2) {
    const sorted = [...peerAmountsCents].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const median = sorted[Math.floor(sorted.length / 2)]!;
    if (median > 0n) {
      if (amountCents * 100n > median * 250n) {
        return { detected: true, reason: "Quoted price is >2.5x peer median quotation (potential overpricing anomaly)." };
      }
      if (amountCents * 100n < median * 25n) {
        return { detected: true, reason: "Quoted price is <25% of peer median quotation (potential bait-and-switch anomaly)." };
      }
    }
  }
  return { detected: false, reason: null };
}

function computeRiskLevel(
  status: QuoteShieldStatus,
  signals: ReadonlyArray<QuoteShieldFraudSignal>,
): QuoteShieldRiskLevel {
  if (status === "FAILED" || status === "REVOKED_KEY" || signals.some((s) => s.severity === "CRITICAL")) {
    return "CRITICAL";
  }
  if (status === "EXPIRED" || signals.some((s) => s.severity === "HIGH")) {
    return "HIGH";
  }
  if (status === "UNSIGNED" || signals.some((s) => s.severity === "MEDIUM")) {
    return "MEDIUM";
  }
  return "LOW";
}

function extractSignedEnvelope(quoteData: unknown): SignedQuoteEnvelope | null {
  if (!quoteData || typeof quoteData !== "object" || Array.isArray(quoteData)) return null;
  const raw = (quoteData as Record<string, unknown>).quote_shield;
  if (raw === undefined || raw === null) return null;
  const parsed = signedQuoteEnvelopeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function hasMalformedEnvelope(quoteData: unknown): boolean {
  if (!quoteData || typeof quoteData !== "object" || Array.isArray(quoteData)) return false;
  const raw = (quoteData as Record<string, unknown>).quote_shield;
  if (raw === undefined || raw === null) return false;
  return !signedQuoteEnvelopeSchema.safeParse(raw).success;
}

/**
 * Pure read-only verification of a quotation (either from a stored quote + revision or a newly submitted quote).
 * Re-checks Ed25519 signature, CURRENT key status (revocation/expiry), registered payee_address, exact BigInt
 * arithmetic, validity window, prompt injection patterns, and peer price anomalies.
 */
export async function evaluateQuoteShieldReadOnly(
  db: Queryable,
  input: {
    quoteId: string;
    procurementId: string;
    supplierId: string;
    amountLkr: string;
    quoteData: unknown;
    revisionNumber?: number;
    storedCanonicalPayload?: string | null;
    storedQuoteHash?: string | null;
    storedKeyId?: string | null;
    storedSignatureHex?: string | null;
    now?: Date;
  },
): Promise<{
  result: QuoteShieldVerificationResult;
  canonicalPayload: string;
  signingKeyId: string | null;
  signatureHex: string | null;
  signedAt: Date | null;
  validUntil: Date | null;
}> {
  const now = input.now ?? new Date();
  const quoteId = input.quoteId.toLowerCase();
  const procurementId = input.procurementId.toLowerCase();
  const supplierId = input.supplierId.toLowerCase();
  const revisionNumber = input.revisionNumber ?? 1;

  // Authoritative supplier payee + procurement budget + peer quotes (sequential read-only SELECTs)
  const supRes = await db.query("SELECT payee_address FROM suppliers WHERE id = $1", [supplierId]);
  const procRes = await db.query("SELECT budget::text AS budget FROM procurements WHERE id = $1", [procurementId]);
  const peerRes = await db.query("SELECT id, amount::text AS amount FROM supplier_quotes WHERE procurement_id = $1 AND id <> $2", [
    procurementId,
    quoteId,
  ]);
  const storedPayee = (supRes.rows[0]?.payee_address as string | null) ?? null;
  const budgetCents = procRes.rows[0]?.budget ? toCents(String(procRes.rows[0].budget)) : null;
  const peerAmountsCents = peerRes.rows.map((r) => toCents(String(r.amount)));

  const checks: QuoteShieldCheck[] = [];
  const reasonCodes: QuoteShieldReasonCode[] = [];
  const fraudSignals: QuoteShieldFraudSignal[] = [];
  const addCode = (code: QuoteShieldReasonCode) => {
    if (!reasonCodes.includes(code)) reasonCodes.push(code);
  };

  // Determine signed envelope (either from stored revision columns or quoteData.quote_shield)
  let envelope: SignedQuoteEnvelope | null = null;
  if (input.storedCanonicalPayload && input.storedKeyId && input.storedSignatureHex) {
    try {
      const parsedPayload = canonicalQuotePayloadSchema.safeParse(JSON.parse(input.storedCanonicalPayload));
      if (parsedPayload.success) {
        envelope = {
          payload: parsedPayload.data,
          key_id: input.storedKeyId,
          signature_hex: input.storedSignatureHex,
        };
      }
    } catch {
      envelope = null;
    }
  } else {
    envelope = extractSignedEnvelope(input.quoteData);
  }
  const malformed = envelope === null && hasMalformedEnvelope(input.quoteData);

  let status: QuoteShieldStatus = "UNSIGNED";
  let cryptoVerified = false;
  let signingKeyId: string | null = null;
  let signingKeyFingerprint: string | null = null;
  let signingKeyStatus: SupplierKeyStatus | null = null;
  let payeeBound = false;
  let arithmeticValid = true;
  let withinValidity = true;
  let canonicalPayload: string;
  let quoteHash: string;
  let signatureHex: string | null = null;
  let signedAt: Date | null = null;
  let validUntil: Date | null = null;

  const amountCents = toCents(input.amountLkr);

  if (malformed) {
    status = "FAILED";
    canonicalPayload = canonicalize(input.quoteData ?? {});
    quoteHash = sha256Hex(canonicalPayload);
    addCode("QUOTE_SIGNATURE_INVALID");
    fraudSignals.push({
      code: "QUOTE_SIGNATURE_INVALID",
      severity: "CRITICAL",
      message: "Malformed quote_shield cryptographic envelope rejected.",
    });
    checks.push({
      key: "signature_integrity",
      label: "Ed25519 Quotation Signature",
      status: "FAIL",
      reason_code: "QUOTE_SIGNATURE_INVALID",
      detail: "quote_shield envelope failed strict canonical schema validation.",
    });
    checks.push({
      key: "key_authority",
      label: "Supplier Signing Key Authority",
      status: "FAIL",
      reason_code: "QUOTE_SIGNING_KEY_UNKNOWN",
      detail: "Cannot verify key authority for malformed envelope.",
    });
    checks.push({
      key: "validity_window",
      label: "Quotation Validity Window",
      status: "NOT_APPLICABLE",
      detail: "Malformed envelope has no trusted validity timestamp.",
    });
    checks.push({
      key: "payee_binding",
      label: "Registered Payee Address Binding",
      status: "FAIL",
      reason_code: "QUOTE_PAYEE_MISMATCH",
      detail: "Malformed envelope cannot bind supplier payee address.",
    });
  } else if (envelope === null) {
    // Legacy unsigned quotation — preserve compatibility while transparently flagging UNSIGNED
    canonicalPayload = input.storedCanonicalPayload ?? canonicalize(input.quoteData ?? {});
    quoteHash = sha256Hex(canonicalPayload);
    status = "UNSIGNED";
    addCode("QUOTE_UNSIGNED");
    checks.push({
      key: "signature_integrity",
      label: "Ed25519 Quotation Signature",
      status: "WARN",
      reason_code: "QUOTE_UNSIGNED",
      detail: "Legacy unsigned quotation (no Ed25519 supplier signature attached).",
    });
    checks.push({
      key: "key_authority",
      label: "Supplier Signing Key Authority",
      status: "NOT_APPLICABLE",
      detail: "No supplier signing key referenced.",
    });
    checks.push({
      key: "validity_window",
      label: "Quotation Validity Window",
      status: "NOT_APPLICABLE",
      detail: "No signed valid_until deadline present on unsigned quote.",
    });
    payeeBound = storedPayee !== null && storedPayee.startsWith("addr_test1");
    checks.push({
      key: "payee_binding",
      label: "Registered Payee Address Binding",
      status: payeeBound ? "PASS" : "WARN",
      detail: payeeBound
        ? "Authoritative server supplier record has a registered Preprod payee address."
        : "Supplier has no registered Preprod payee address yet.",
    });
    checks.push({
      key: "arithmetic_consistency",
      label: "Integer-Cent Arithmetic Consistency",
      status: "PASS",
      detail: `Stored quotation total is LKR ${input.amountLkr}.`,
    });
  } else {
    // Full Ed25519 signed quotation verification!
    const payload = envelope.payload;
    canonicalPayload = canonicalize(payload);
    quoteHash = sha256Hex(canonicalPayload);
    signingKeyId = envelope.key_id;
    signatureHex = envelope.signature_hex;
    signedAt = new Date(payload.issued_at);
    validUntil = new Date(payload.valid_until);

    let hasHardFailure = false;
    let hasRevokedKey = false;
    let hasExpiredQuote = false;

    // 0. Check stored quote_hash tamper if verifying an existing revision
    if (input.storedQuoteHash && input.storedQuoteHash !== quoteHash) {
      hasHardFailure = true;
      addCode("QUOTE_HASH_MISMATCH");
      fraudSignals.push({
        code: "QUOTE_HASH_MISMATCH",
        severity: "CRITICAL",
        message: "Stored quote_hash does not match SHA-256 of canonical_quote_payload.",
      });
    }

    // 1. Scope binding: procurement_id & supplier_id
    if (payload.procurement_id.toLowerCase() !== procurementId) {
      hasHardFailure = true;
      addCode("QUOTE_PROCUREMENT_MISMATCH");
      fraudSignals.push({
        code: "QUOTE_PROCUREMENT_MISMATCH",
        severity: "CRITICAL",
        message: "Signed quotation procurement_id does not match target procurement (cross-procurement replay).",
      });
    }
    if (payload.supplier_id.toLowerCase() !== supplierId) {
      hasHardFailure = true;
      addCode("QUOTE_SUPPLIER_MISMATCH");
      fraudSignals.push({
        code: "QUOTE_SUPPLIER_MISMATCH",
        severity: "CRITICAL",
        message: "Signed quotation supplier_id does not match target supplier.",
      });
    }
    if (payload.revision_number !== revisionNumber) {
      hasHardFailure = true;
      addCode("QUOTE_REVISION_MISMATCH");
      fraudSignals.push({
        code: "QUOTE_REVISION_MISMATCH",
        severity: "CRITICAL",
        message: `Signed payload revision_number (${payload.revision_number}) does not match stored revision (${revisionNumber}).`,
      });
    }

    // 2. Key Authority check against authoritative supplier_signing_keys table
    const keyRes = await db.query(
      `SELECT * FROM supplier_signing_keys WHERE key_id = $1`,
      [envelope.key_id],
    );
    const keyRow = keyRes.rows[0] ? toKeyRecord(keyRes.rows[0]) : null;
    if (!keyRow) {
      hasHardFailure = true;
      addCode("QUOTE_SIGNING_KEY_UNKNOWN");
      fraudSignals.push({
        code: "QUOTE_SIGNING_KEY_UNKNOWN",
        severity: "CRITICAL",
        message: `Unenrolled supplier signing key '${envelope.key_id}'.`,
      });
      checks.push({
        key: "key_authority",
        label: "Supplier Signing Key Authority",
        status: "FAIL",
        reason_code: "QUOTE_SIGNING_KEY_UNKNOWN",
        detail: `Signing key ${envelope.key_id} is not enrolled in supplier_signing_keys.`,
      });
      checks.push({
        key: "signature_integrity",
        label: "Ed25519 Quotation Signature",
        status: "FAIL",
        reason_code: "QUOTE_SIGNATURE_INVALID",
        detail: "Signature cannot be verified without an enrolled supplier public key.",
      });
    } else {
      signingKeyFingerprint = keyRow.public_key_fingerprint;
      signingKeyStatus = keyRow.status;

      // Verify Ed25519 signature mathematically over canonical JSON bytes
      const sigValid = verifyEd25519MessageHex(canonicalPayload, envelope.signature_hex, keyRow.public_key_pem);
      if (!sigValid) {
        hasHardFailure = true;
        addCode("QUOTE_SIGNATURE_INVALID");
        fraudSignals.push({
          code: "QUOTE_SIGNATURE_INVALID",
          severity: "CRITICAL",
          message: "Ed25519 signature verification failed (quotation payload or signature was tampered).",
        });
        checks.push({
          key: "signature_integrity",
          label: "Ed25519 Quotation Signature",
          status: "FAIL",
          reason_code: "QUOTE_SIGNATURE_INVALID",
          detail: "Ed25519 verification failed against enrolled public key.",
        });
      } else {
        cryptoVerified = true;
        checks.push({
          key: "signature_integrity",
          label: "Ed25519 Quotation Signature",
          status: "PASS",
          reason_code: "QUOTE_SIGNATURE_VALID",
          detail: `Ed25519 signature verified over SHA-256 ${quoteHash.slice(0, 16)}…`,
        });
      }

      // Check supplier ownership, revocation, rotation, and expiry of key
      if (keyRow.supplier_id.toLowerCase() !== supplierId) {
        hasHardFailure = true;
        addCode("QUOTE_SIGNING_KEY_SUPPLIER_MISMATCH");
        fraudSignals.push({
          code: "QUOTE_SIGNING_KEY_SUPPLIER_MISMATCH",
          severity: "CRITICAL",
          message: "Signing key belongs to a different supplier (impersonation attempt).",
        });
        checks.push({
          key: "key_authority",
          label: "Supplier Signing Key Authority",
          status: "FAIL",
          reason_code: "QUOTE_SIGNING_KEY_SUPPLIER_MISMATCH",
          detail: `Key ${keyRow.key_id} belongs to another supplier.`,
        });
      } else if (keyRow.status === "REVOKED" || keyRow.revoked_at !== null) {
        hasRevokedKey = true;
        addCode("QUOTE_SIGNING_KEY_REVOKED");
        fraudSignals.push({
          code: "QUOTE_SIGNING_KEY_REVOKED",
          severity: "CRITICAL",
          message: `Supplier signing key ${keyRow.key_id} has been REVOKED (${keyRow.revocation_reason ?? "revoked"}).`,
        });
        checks.push({
          key: "key_authority",
          label: "Supplier Signing Key Authority",
          status: "FAIL",
          reason_code: "QUOTE_SIGNING_KEY_REVOKED",
          detail: `Key ${keyRow.key_id} is REVOKED; quotations signed by revoked keys are ineligible.`,
        });
      } else if (keyRow.expires_at.getTime() <= now.getTime()) {
        hasHardFailure = true;
        addCode("QUOTE_SIGNING_KEY_EXPIRED");
        fraudSignals.push({
          code: "QUOTE_SIGNING_KEY_EXPIRED",
          severity: "HIGH",
          message: `Supplier signing key ${keyRow.key_id} expired at ${keyRow.expires_at.toISOString()}.`,
        });
        checks.push({
          key: "key_authority",
          label: "Supplier Signing Key Authority",
          status: "FAIL",
          reason_code: "QUOTE_SIGNING_KEY_EXPIRED",
          detail: `Key ${keyRow.key_id} expired at ${keyRow.expires_at.toISOString()}.`,
        });
      } else if (keyRow.status === "ROTATED") {
        hasHardFailure = true;
        addCode("QUOTE_SIGNING_KEY_REVOKED");
        checks.push({
          key: "key_authority",
          label: "Supplier Signing Key Authority",
          status: "FAIL",
          reason_code: "QUOTE_SIGNING_KEY_REVOKED",
          detail: `Key ${keyRow.key_id} was rotated to ${keyRow.superseded_by_key_id ?? "newer key"}.`,
        });
      } else {
        checks.push({
          key: "key_authority",
          label: "Supplier Signing Key Authority",
          status: "PASS",
          detail: `ACTIVE Ed25519 key ${keyRow.key_id} (fp ${keyRow.public_key_fingerprint.slice(0, 12)}…) verified for supplier.`,
        });
      }
    }

    // 3. Validity Window
    if (validUntil.getTime() <= now.getTime()) {
      withinValidity = false;
      hasExpiredQuote = true;
      addCode("QUOTE_EXPIRED");
      fraudSignals.push({
        code: "QUOTE_EXPIRED",
        severity: "HIGH",
        message: `Quotation validity expired at ${validUntil.toISOString()}.`,
      });
      checks.push({
        key: "validity_window",
        label: "Quotation Validity Window",
        status: "FAIL",
        reason_code: "QUOTE_EXPIRED",
        detail: `Quotation expired at ${validUntil.toISOString()}.`,
      });
    } else {
      checks.push({
        key: "validity_window",
        label: "Quotation Validity Window",
        status: "PASS",
        detail: `Quotation valid until ${validUntil.toISOString()}.`,
      });
    }

    // 4. Authoritative Registered Payee Address Binding
    if (storedPayee === null || payload.payee_address.trim() !== storedPayee.trim()) {
      payeeBound = false;
      hasHardFailure = true;
      addCode("QUOTE_PAYEE_MISMATCH");
      fraudSignals.push({
        code: "QUOTE_PAYEE_MISMATCH",
        severity: "CRITICAL",
        message: "Signed quotation payee_address does not match the supplier's registered Preprod payee address.",
      });
      checks.push({
        key: "payee_binding",
        label: "Registered Payee Address Binding",
        status: "FAIL",
        reason_code: "QUOTE_PAYEE_MISMATCH",
        detail: storedPayee
          ? "Quotation payee_address diverges from registered suppliers.payee_address."
          : "Supplier has no registered payee_address in PostgreSQL.",
      });
    } else {
      payeeBound = true;
      checks.push({
        key: "payee_binding",
        label: "Registered Payee Address Binding",
        status: "PASS",
        detail: `Matches registered Cardano Preprod payee (${storedPayee.slice(0, 18)}…).`,
      });
    }

    // 5. Exact BigInt Integer-Cent Arithmetic Consistency
    let sumCents = 0n;
    let lineMismatch = false;
    for (const item of payload.items) {
      const expectedLine = BigInt(item.quantity) * toCents(item.unit_price_lkr);
      const actualLine = toCents(item.line_total_lkr);
      if (expectedLine !== actualLine) lineMismatch = true;
      sumCents += actualLine;
    }
    const payloadTotalCents = toCents(payload.total_lkr);
    if (lineMismatch || sumCents !== payloadTotalCents || payloadTotalCents !== amountCents) {
      arithmeticValid = false;
      hasHardFailure = true;
      addCode("QUOTE_ARITHMETIC_MISMATCH");
      fraudSignals.push({
        code: "QUOTE_ARITHMETIC_MISMATCH",
        severity: "CRITICAL",
        message: "Quotation line-item totals or signed total_lkr do not match submitted quotation amount.",
      });
      checks.push({
        key: "arithmetic_consistency",
        label: "Integer-Cent Arithmetic Consistency",
        status: "FAIL",
        reason_code: "QUOTE_ARITHMETIC_MISMATCH",
        detail: "Exact BigInt line-item sum or total_lkr mismatches stored quote amount.",
      });
    } else {
      checks.push({
        key: "arithmetic_consistency",
        label: "Integer-Cent Arithmetic Consistency",
        status: "PASS",
        detail: `All ${payload.items.length} line item(s) sum exactly to LKR ${payload.total_lkr}.`,
      });
    }

    if (hasRevokedKey) {
      status = "REVOKED_KEY";
    } else if (hasHardFailure) {
      status = "FAILED";
    } else if (hasExpiredQuote) {
      status = "EXPIRED";
    } else {
      status = "VERIFIED";
      addCode("QUOTE_SIGNATURE_VALID");
    }
  }

  // 6. Prompt Injection Guard (runs on BOTH signed and unsigned quotes)
  const injectionHits = detectPromptInjections(input.quoteData);
  const promptInjectionDetected = injectionHits.length > 0;
  if (promptInjectionDetected) {
    addCode("QUOTE_PROMPT_INJECTION_DETECTED");
    fraudSignals.push({
      code: "QUOTE_PROMPT_INJECTION_DETECTED",
      severity: "HIGH",
      message: `Suspicious instruction smuggling detected in quotation text: ${injectionHits.join(", ")}.`,
    });
    checks.push({
      key: "prompt_injection_guard",
      label: "Prompt Injection & Instruction Smuggling Guard",
      status: "FAIL",
      reason_code: "QUOTE_PROMPT_INJECTION_DETECTED",
      detail: `Detected untrusted instruction patterns: ${injectionHits.join(", ")}.`,
    });
  } else {
    checks.push({
      key: "prompt_injection_guard",
      label: "Prompt Injection & Instruction Smuggling Guard",
      status: "PASS",
      detail: "No instruction-override or restricted-file smuggling patterns detected.",
    });
  }

  // 7. Commercial Price Anomaly Guard
  const anomaly = detectPriceAnomaly(amountCents, budgetCents, peerAmountsCents);
  if (anomaly.detected) {
    addCode("QUOTE_PRICE_ANOMALY");
    fraudSignals.push({
      code: "QUOTE_PRICE_ANOMALY",
      severity: "MEDIUM",
      message: anomaly.reason!,
    });
    checks.push({
      key: "price_anomaly_guard",
      label: "Commercial Price Consistency Guard",
      status: "WARN",
      reason_code: "QUOTE_PRICE_ANOMALY",
      detail: anomaly.reason!,
    });
  } else {
    checks.push({
      key: "price_anomaly_guard",
      label: "Commercial Price Consistency Guard",
      status: "PASS",
      detail: "Quoted total is consistent with procurement budget and peer quotes.",
    });
  }

  const riskLevel = computeRiskLevel(status, fraudSignals);
  const result: QuoteShieldVerificationResult = {
    quote_id: quoteId,
    procurement_id: procurementId,
    supplier_id: supplierId,
    revision_number: revisionNumber,
    quote_hash: quoteHash,
    status,
    risk_level: riskLevel,
    cryptographic_verified: cryptoVerified && status === "VERIFIED",
    signing_key_id: signingKeyId,
    signing_key_fingerprint: signingKeyFingerprint,
    signing_key_status: signingKeyStatus,
    payee_bound: payeeBound,
    arithmetic_valid: arithmeticValid,
    within_validity: withinValidity,
    prompt_injection_detected: promptInjectionDetected,
    price_anomaly_detected: anomaly.detected,
    reason_codes: reasonCodes,
    checks,
    fraud_signals: fraudSignals,
    verified_at: now.toISOString(),
    evidence_label: QUOTE_SHIELD_EVIDENCE_LABEL,
  };

  return { result, canonicalPayload, signingKeyId, signatureHex, signedAt, validUntil };
}

/** Verifies and appends a new immutable row to quote_revisions (AQT5). */
export async function storeQuoteRevision(
  db: Queryable,
  input: {
    quoteId: string;
    procurementId: string;
    supplierId: string;
    amountLkr: string;
    quoteData: unknown;
    now?: Date;
  },
): Promise<QuoteShieldVerificationResult> {
  const quoteId = input.quoteId.toLowerCase();
  const prevRes = await db.query(
    `SELECT COALESCE(MAX(revision_number), 0)::int AS max_rev FROM quote_revisions WHERE quote_id = $1`,
    [quoteId],
  );
  const nextRevision = Number(prevRes.rows[0]?.max_rev ?? 0) + 1;

  const evaluated = await evaluateQuoteShieldReadOnly(db, {
    ...input,
    revisionNumber: nextRevision,
  });

  await db.query(
    `INSERT INTO quote_revisions
       (quote_id, procurement_id, supplier_id, revision_number, canonical_quote_payload, quote_hash,
        signing_key_id, signature_hex, signed_at, valid_until, verification_status, fraud_risk_level, verification_report)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
    [
      quoteId,
      input.procurementId.toLowerCase(),
      input.supplierId.toLowerCase(),
      nextRevision,
      evaluated.canonicalPayload,
      evaluated.result.quote_hash,
      evaluated.signingKeyId,
      evaluated.signatureHex,
      evaluated.signedAt,
      evaluated.validUntil,
      evaluated.result.status,
      evaluated.result.risk_level,
      JSON.stringify(evaluated.result),
    ],
  );

  return evaluated.result;
}

/**
 * Pure read-only verification of a stored quote's latest immutable revision against LIVE key/payee/time state.
 * Also checks optional expected `quote_revision` and `quote_hash` bindings (AQT5).
 */
export async function verifyStoredQuoteReadOnly(
  db: Queryable,
  input: {
    quoteId: string;
    procurementId: string;
    expectedRevision?: number;
    expectedQuoteHash?: string;
    now?: Date;
  },
): Promise<{
  result: QuoteShieldVerificationResult;
  hasSignedRevision: boolean;
  supplierHasEnrolledKey: boolean;
  bindingOk: boolean;
} | null> {
  const quoteId = input.quoteId.toLowerCase();
  const procurementId = input.procurementId.toLowerCase();

  const qRes = await db.query(
    `SELECT id, procurement_id, supplier_id, amount::text AS amount, quote_data
       FROM supplier_quotes
      WHERE id = $1 AND procurement_id = $2`,
    [quoteId, procurementId],
  );
  const qRow = qRes.rows[0];
  if (!qRow) return null;

  const revRes = await db.query(
    `SELECT * FROM quote_revisions
      WHERE quote_id = $1
      ORDER BY revision_number DESC
      LIMIT 1`,
    [quoteId],
  );
  const revRow = revRes.rows[0] as QuoteRevisionRow | undefined;

  // Check whether this supplier has any enrolled QuoteShield signing key (prevents downgrade-to-unsigned bypass)
  const enrolledKeyRes = await db.query(
    `SELECT 1 FROM supplier_signing_keys WHERE supplier_id = $1 LIMIT 1`,
    [String(qRow.supplier_id)],
  );
  const supplierHasEnrolledKey = enrolledKeyRes.rows.length > 0;

  const evaluated = await evaluateQuoteShieldReadOnly(db, {
    quoteId,
    procurementId,
    supplierId: String(qRow.supplier_id),
    amountLkr: String(qRow.amount),
    quoteData: qRow.quote_data,
    revisionNumber: revRow ? Number(revRow.revision_number) : 1,
    storedCanonicalPayload: revRow?.canonical_quote_payload ?? null,
    storedQuoteHash: revRow?.quote_hash ?? null,
    storedKeyId: revRow?.signing_key_id ?? null,
    storedSignatureHex: revRow?.signature_hex ?? null,
    now: input.now,
  });

  let bindingOk = true;
  const result = evaluated.result;
  if (input.expectedRevision !== undefined && input.expectedRevision !== result.revision_number) {
    bindingOk = false;
    if (!result.reason_codes.includes("QUOTE_REVISION_MISMATCH")) {
      result.reason_codes.push("QUOTE_REVISION_MISMATCH");
    }
    result.fraud_signals.push({
      code: "QUOTE_REVISION_MISMATCH",
      severity: "CRITICAL",
      message: `Requested quote_revision ${input.expectedRevision} does not match latest stored revision ${result.revision_number}.`,
    });
  }
  if (
    input.expectedQuoteHash !== undefined &&
    input.expectedQuoteHash.toLowerCase() !== result.quote_hash.toLowerCase()
  ) {
    bindingOk = false;
    if (!result.reason_codes.includes("QUOTE_BINDING_MISMATCH")) {
      result.reason_codes.push("QUOTE_BINDING_MISMATCH");
    }
    result.fraud_signals.push({
      code: "QUOTE_BINDING_MISMATCH",
      severity: "CRITICAL",
      message: "Requested quote_hash does not match latest verified quotation revision hash.",
    });
  }

  const hasSignedRevision =
    (revRow?.signing_key_id !== null && revRow?.signing_key_id !== undefined) ||
    extractSignedEnvelope(qRow.quote_data) !== null ||
    hasMalformedEnvelope(qRow.quote_data);

  return { result, hasSignedRevision, supplierHasEnrolledKey, bindingOk };
}

/** Lists live read-only QuoteShield verification evidence for every quote on an owner's procurement (AQT6). */
export async function listProcurementQuoteAuthenticity(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  now: Date = new Date(),
): Promise<QuoteShieldVerificationResult[]> {
  const quotesRes = await db.query(
    `SELECT q.id
       FROM supplier_quotes q
       JOIN procurements p ON p.id = q.procurement_id
      WHERE p.owner_id = $1 AND q.procurement_id = $2
      ORDER BY q.id`,
    [ownerId, procurementId.toLowerCase()],
  );
  const results: QuoteShieldVerificationResult[] = [];
  for (const row of quotesRes.rows) {
    const verified = await verifyStoredQuoteReadOnly(db, {
      quoteId: String(row.id),
      procurementId,
      now,
    });
    if (verified) results.push(verified.result);
  }
  return results;
}

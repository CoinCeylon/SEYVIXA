// T5.5: POST /api/suppliers/:id/verify (Blueprint 6.6, 7, 13; guide Section 4.3).
// Two modes on one endpoint:
//  1. Without a proof: issue single-use challenge bound to (procurement_id, supplier_id) with short TTL.
//  2. With a proof: verify zero-knowledge proof against challenge, subject binding, issuer allowlist, and expiry.
// Atomically marks challenge used to prevent replay attacks across procurements.

import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  idSchema,
  MIDNIGHT_LEVEL_1_UI_LABEL,
  MIDNIGHT_LEVEL_2_UI_LABEL,
  type MidnightVerificationEvidence,
} from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import {
  checkEligibilityLedgerBinding,
  type EligibilityLedgerDecoder,
  type LedgerDecoding,
  type MidnightVerificationOutcome,
} from "./midnight-ledger-state.ts";
import {
  consumeMidnightChallenge,
  findMidnightChallenge,
  getOwnedProcurement,
  insertMidnightChallenge,
  supplierExists,
} from "./owner-scope.ts";

export const ALLOWLISTED_ISSUER_REF = "SEYVIXA Demo Supplier Registry (simulated)";
export const MIDNIGHT_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
/** Blueprint §13 / DECISIONS.md T5.4-R: Level 1 label is ONLY used after live Midnight Preview ZK proof verification. */
export const MIDNIGHT_LEVEL_1_LABEL = "Midnight eligibility proof (simulated issuer)";
/** Blueprint §13 / DECISIONS.md T5.7 & T5.4-R: Level 2 label in force whenever live Preview verification is not wired. */
export const MIDNIGHT_LEVEL_2_LABEL = "Midnight toolchain demo (example contract). Supplier eligibility is simulated.";
export const MIDNIGHT_FALLBACK_LABEL = MIDNIGHT_LEVEL_2_LABEL;

const HEX_64_RE = /^[0-9a-f]{64}$/i;

export interface MidnightProofVerifyInput {
  readonly supplierId: string;
  readonly challengeNonce: string;
  readonly proof: Record<string, unknown>;
  readonly verificationTime: Date;
}

export interface MidnightProofVerifyOutput {
  readonly valid: boolean;
  readonly level: 1 | 2;
  /** On-chain Midnight Preview transaction hash (64-hex) when verified at Level 1. */
  readonly txHash?: string;
  /** Verified Midnight Preview contract address when verified at Level 1. */
  readonly contractAddress?: string;
  readonly reason?: string;
  /** Distinct verification outcome (additive). `PROOF_VERIFIED` only when `valid` is true. */
  readonly outcome?: MidnightVerificationOutcome;
  /** How the on-chain ledger state was read (additive). Absent when verification stopped before reading state. */
  readonly decoding?: LedgerDecoding;
}

export interface MidnightProofVerifier {
  verify(input: MidnightProofVerifyInput): Promise<MidnightProofVerifyOutput>;
}

/**
 * Real Midnight Preview testnet indexer verifier for `contracts/midnight/eligibility/supplier_eligibility.compact`.
 * Queries the Preview GraphQL indexer for the submitted `tx_hash`, confirms execution against the deployed
 * contract address, validates issuer/expiry metadata, and verifies public ledger outputs
 * (`last_verified_supplier`, `last_challenge_nonce`). Fails closed on any network, timeout, schema, or state mismatch.
 */
export function createMidnightPreviewVerifier(config: {
  readonly indexerUrl: string;
  readonly contractAddress: string;
  readonly allowlistedIssuerRef?: string;
  readonly timeoutMs?: number;
  readonly fetch?: typeof globalThis.fetch;
  /** Decoder built from the compiled contract (`ledger()`); required to read opaque serialized state exactly. */
  readonly ledgerDecoder?: EligibilityLedgerDecoder;
  /** Explicit degraded opt-in to the pre-hardening substring scan of opaque state. Default: false (fail closed). */
  readonly allowLegacyOpaqueSubstringScan?: boolean;
}): MidnightProofVerifier {
  const fetchFn = config.fetch ?? globalThis.fetch;
  const endpoint = config.indexerUrl.trim();
  const expectedContract = config.contractAddress.trim().toLowerCase();
  const expectedIssuer = config.allowlistedIssuerRef ?? ALLOWLISTED_ISSUER_REF;
  const timeoutMs = config.timeoutMs ?? 8_000;

  return {
    async verify(input: MidnightProofVerifyInput): Promise<MidnightProofVerifyOutput> {
      const rawTxHash = String(input.proof.tx_hash ?? input.proof.midnight_tx_hash ?? "").trim().toLowerCase();
      if (!HEX_64_RE.test(rawTxHash)) {
        return {
          valid: false,
          level: 1,
          contractAddress: expectedContract,
          outcome: "PROOF_INVALID",
          reason: "Midnight Preview verification requires a valid 64-hex tx_hash in proof (boolean verified=true is never trusted).",
        };
      }

      // If issuer or expiry metadata is supplied alongside the Preview tx, enforce them fail-closed
      const suppliedIssuer = input.proof.issuer_ref ?? input.proof.issuer;
      if (suppliedIssuer !== undefined && String(suppliedIssuer) !== expectedIssuer) {
        return {
          valid: false,
          level: 1,
          contractAddress: expectedContract,
          outcome: "ISSUER_UNTRUSTED",
          reason: `Issuer mismatch: credential issued by '${String(suppliedIssuer)}', expected allowlisted registry '${expectedIssuer}'.`,
        };
      }
      if (input.proof.expiry_date !== undefined && input.proof.expiry_date !== null) {
        const exp = new Date(String(input.proof.expiry_date));
        if (Number.isNaN(exp.getTime()) || exp < input.verificationTime) {
          return {
            valid: false,
            level: 1,
            contractAddress: expectedContract,
            outcome: "CREDENTIAL_EXPIRED",
            reason: `Credential expired or invalid expiry_date (${String(input.proof.expiry_date)}).`,
          };
        }
      }

      const query = `query VerifyEligibilityTx($hash: HexEncoded!) {
        transactions(offset: { hash: $hash }) {
          hash
          contractActions {
            address
            state
          }
        }
      }`;

      let body: unknown;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchFn(endpoint, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, variables: { hash: rawTxHash } }),
        });
        if (!res.ok) {
          return {
            valid: false,
            level: 1,
            contractAddress: expectedContract,
            outcome: "VERIFICATION_INCOMPLETE",
            reason: `Midnight Preview indexer returned HTTP ${String(res.status)}.`,
          };
        }
        body = await res.json();
      } catch (err) {
        const isAbort = err instanceof Error && err.name === "AbortError";
        return {
          valid: false,
          level: 1,
          contractAddress: expectedContract,
          outcome: "VERIFICATION_INCOMPLETE",
          reason: isAbort
            ? `Midnight Preview indexer timed out after ${timeoutMs}ms (fail closed).`
            : "Midnight Preview indexer unreachable (fail closed).",
        };
      } finally {
        clearTimeout(timer);
      }

      const txs = (body as { data?: { transactions?: Array<{ hash?: string; contractActions?: Array<{ address?: string; state?: unknown }> }> } })?.data?.transactions;
      if (!Array.isArray(txs) || txs.length === 0) {
        return {
          valid: false,
          level: 1,
          contractAddress: expectedContract,
          outcome: "VERIFICATION_INCOMPLETE",
          reason: "Transaction not found on Midnight Preview indexer.",
        };
      }

      const matchingAction = txs
        .flatMap((tx) => tx.contractActions ?? [])
        .find((act) => String(act.address ?? "").trim().toLowerCase() === expectedContract);
      if (!matchingAction) {
        return {
          valid: false,
          level: 1,
          contractAddress: expectedContract,
          outcome: "PROOF_INVALID",
          reason: "Midnight Preview transaction does not target the configured eligibility contract.",
        };
      }

      // Exact structured binding of the public ledger fields (no substring matching over serialized text).
      const binding = checkEligibilityLedgerBinding(
        matchingAction.state,
        { supplierId: input.supplierId, challengeNonce: input.challengeNonce },
        {
          ...(config.ledgerDecoder ? { decoder: config.ledgerDecoder } : {}),
          ...(config.allowLegacyOpaqueSubstringScan ? { allowLegacyOpaqueSubstringScan: true } : {}),
        },
      );
      if (!binding.ok) {
        return {
          valid: false,
          level: 1,
          contractAddress: expectedContract,
          outcome: binding.outcome,
          reason: `Midnight Preview contract state does not bind both supplier_id and single-use challenge_nonce (${binding.code}): ${binding.reason}`,
        };
      }

      // A substring match over opaque state is degraded: it never earns Level 1, an evidence hash or PROOF_VERIFIED.
      if (binding.decoding === "legacy_opaque_substring") {
        return {
          valid: true,
          level: 2,
          contractAddress: expectedContract,
          decoding: binding.decoding,
          reason: "Degraded legacy substring match of opaque Midnight state; not exact decoding, so not Level 1.",
        };
      }
      return {
        valid: true,
        level: 1,
        txHash: rawTxHash,
        contractAddress: expectedContract,
        outcome: "PROOF_VERIFIED",
        decoding: binding.decoding,
      };
    },
  };
}

// Request schemas
export const issueChallengeRequestSchema = z.strictObject({
  procurement_id: idSchema,
});

export const verifyProofRequestSchema = z.strictObject({
  procurement_id: idSchema,
  challenge_id: idSchema,
  proof: z.record(z.string(), z.unknown()),
  verification_date: z.string().datetime().optional(),
});

export type IssueChallengeRequest = z.infer<typeof issueChallengeRequestSchema>;
export type VerifyProofRequest = z.infer<typeof verifyProofRequestSchema>;

export type ChallengeResponse = {
  mode: "challenge";
  challenge_id: string;
  challenge_nonce: string;
  procurement_id: string;
  supplier_id: string;
  expires_at: string;
};

export type VerifyResponse = {
  mode: "verify";
  valid: boolean;
  supplier_id: string;
  issuer_ref: string;
  verification_reference: string;
  fallback_label: string;
  verification_mode: "midnight_preview_zk" | "simulated_fallback";
  verification_level: 1 | 2;
  verification_level_label: typeof MIDNIGHT_LEVEL_1_UI_LABEL | typeof MIDNIGHT_LEVEL_2_UI_LABEL;
  verified_at: string;
  challenge_nonce: string;
  credential_expiry?: string;
  contract_address?: string;
  midnight_tx_hash?: string;
  reason?: string;
};

export type SupplierVerifyResult =
  | { kind: "CHALLENGE_ISSUED"; data: ChallengeResponse }
  | { kind: "VERIFIED"; data: VerifyResponse }
  | { kind: "BAD_REQUEST"; reason: string; status: number };

// Helper to issue challenge
export async function issueChallenge(
  db: Queryable,
  input: { ownerId: string; procurementId: string; supplierId: string; now?: Date },
): Promise<SupplierVerifyResult> {
  const now = input.now ?? new Date();

  // 1. Verify procurement belongs to the owner session
  const procurement = await getOwnedProcurement(db, input.ownerId, input.procurementId);
  if (!procurement) {
    return { kind: "BAD_REQUEST", reason: "Procurement not found or not owned by session", status: 404 };
  }

  // 2. Verify supplier exists
  const hasSupplier = await supplierExists(db, input.supplierId);
  if (!hasSupplier) {
    return { kind: "BAD_REQUEST", reason: "Supplier not found", status: 404 };
  }

  // 3. Generate random 32-byte hex nonce
  const nonce = randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + MIDNIGHT_CHALLENGE_TTL_MS);

  const challengeId = await insertMidnightChallenge(db, {
    ownerId: input.ownerId,
    procurementId: input.procurementId,
    supplierId: input.supplierId,
    nonce,
    expiresAt,
  });

  return {
    kind: "CHALLENGE_ISSUED",
    data: {
      mode: "challenge",
      challenge_id: challengeId,
      challenge_nonce: nonce,
      procurement_id: input.procurementId,
      supplier_id: input.supplierId,
      expires_at: expiresAt.toISOString(),
    },
  };
}

// Helper to verify proof
export async function verifyProof(
  db: Queryable,
  input: {
    ownerId: string;
    supplierId: string;
    procurementId: string;
    challengeId: string;
    proof: Record<string, unknown>;
    verificationDate?: string;
    now?: Date;
    midnightVerifier?: MidnightProofVerifier;
    requireLivePreview?: boolean;
  },
): Promise<SupplierVerifyResult> {
  const now = input.now ?? new Date();

  // 1. Verify procurement belongs to owner
  const procurement = await getOwnedProcurement(db, input.ownerId, input.procurementId);
  if (!procurement) {
    return { kind: "BAD_REQUEST", reason: "Procurement not found or not owned by session", status: 404 };
  }

  // 2. Lookup open challenge
  const challenge = await findMidnightChallenge(db, {
    challengeId: input.challengeId,
    ownerId: input.ownerId,
  });

  if (!challenge) {
    return { kind: "BAD_REQUEST", reason: "CHALLENGE_UNKNOWN: Challenge does not exist or was not issued to caller", status: 400 };
  }

  if (challenge.used_at !== null) {
    return { kind: "BAD_REQUEST", reason: "CHALLENGE_ALREADY_USED: Single-use challenge cannot be replayed", status: 400 };
  }

  if (challenge.expires_at <= now) {
    return { kind: "BAD_REQUEST", reason: "CHALLENGE_EXPIRED: Challenge TTL has expired", status: 400 };
  }

  if (challenge.supplier_id !== input.supplierId) {
    return { kind: "BAD_REQUEST", reason: "SUPPLIER_MISMATCH: Challenge was issued for a different supplier", status: 400 };
  }

  if (challenge.procurement_id !== input.procurementId) {
    return { kind: "BAD_REQUEST", reason: "PROCUREMENT_MISMATCH: Challenge was issued for a different procurement", status: 400 };
  }

  // 3. Atomically consume challenge
  const consumed = await consumeMidnightChallenge(db, {
    challengeId: input.challengeId,
    ownerId: input.ownerId,
    now,
  });

  if (!consumed) {
    return { kind: "BAD_REQUEST", reason: "CHALLENGE_ALREADY_USED: Challenge was consumed in a concurrent request", status: 400 };
  }

  // 4. Evaluate Proof: live Midnight Preview ZK verifier if configured (Level 1), otherwise fail-closed simulated fallback (Level 2, T5.4-R).
  const verificationTime = input.verificationDate ? new Date(input.verificationDate) : now;
  let isValid = true;
  let failureReason: string | undefined;
  let verificationMode: "midnight_preview_zk" | "simulated_fallback" = "simulated_fallback";
  let verificationLevel: 1 | 2 = 2;
  let fallbackLabel = MIDNIGHT_LEVEL_2_LABEL;
  let midnightTxHash: string | undefined;
  let contractAddress: string | undefined;
  const rawExpiry = input.proof.expiry_date ? new Date(String(input.proof.expiry_date)) : null;
  const credentialExpiryIso =
    rawExpiry !== null && !Number.isNaN(rawExpiry.getTime()) ? rawExpiry.toISOString() : undefined;

  if (input.midnightVerifier !== undefined) {
    const zkResult = await input.midnightVerifier.verify({
      supplierId: input.supplierId,
      challengeNonce: challenge.nonce,
      proof: input.proof,
      verificationTime,
    });
    isValid = zkResult.valid;
    failureReason = zkResult.reason;
    contractAddress = zkResult.contractAddress;
    // Level 1 only when the proof really verified. A failed check keeps the Level 2 label (T5.4-R, Blueprint 13).
    if (zkResult.level === 1 && zkResult.valid) {
      verificationMode = "midnight_preview_zk";
      verificationLevel = 1;
      fallbackLabel = MIDNIGHT_LEVEL_1_LABEL;
      midnightTxHash = zkResult.txHash;
    }
  } else if (input.requireLivePreview === true) {
    isValid = false;
    failureReason =
      "MIDNIGHT_PREVIEW_UNAVAILABLE: Live Midnight Preview verifier is not configured; fail closed without simulated fallback.";
  } else {
    const proofSubjectId = String(input.proof.subject_id ?? input.proof.supplier_id ?? "");
    const proofIssuerRef = String(input.proof.issuer_ref ?? input.proof.issuer ?? "");
    const proofChallenge = String(input.proof.challenge_nonce ?? input.proof.challenge ?? "");
    const proofExpiryDate = rawExpiry;

    // Assertion 1: Subject binding (never trust a bare boolean such as { verified: true })
    if (proofSubjectId !== input.supplierId) {
      isValid = false;
      failureReason = `Subject mismatch: credential subject (${proofSubjectId}) does not match evaluated supplier (${input.supplierId})`;
    }

    // Assertion 2: Issuer allowlist check
    if (isValid && proofIssuerRef !== ALLOWLISTED_ISSUER_REF) {
      isValid = false;
      failureReason = `Issuer mismatch: credential issued by '${proofIssuerRef}', expected allowlisted registry '${ALLOWLISTED_ISSUER_REF}'`;
    }

    // Assertion 3: Expiry check (fail closed on missing or invalid date)
    if (isValid && (proofExpiryDate === null || Number.isNaN(proofExpiryDate.getTime()))) {
      isValid = false;
      failureReason = "Credential expiry_date missing or invalid";
    } else if (isValid && proofExpiryDate !== null && proofExpiryDate < verificationTime) {
      isValid = false;
      failureReason = `Credential expired: credential expired on ${proofExpiryDate.toISOString()}, verification date is ${verificationTime.toISOString()}`;
    }

    // Assertion 4: Challenge nonce binding (fail closed on missing or mismatched nonce)
    if (isValid && proofChallenge !== challenge.nonce) {
      isValid = false;
      failureReason = `Challenge nonce mismatch: proof bound to '${proofChallenge}', expected '${challenge.nonce}'`;
    }
  }

  // Record audit policy event
  const decision = isValid ? "ALLOW" : "DENY";
  const reasonCode = isValid ? "ALLOW" : "RESOURCE_OUT_OF_SCOPE";

  await db.query(
    `INSERT INTO policy_events (agent_id, action, decision, reason_code, procurement_id, resource)
     VALUES (NULL, 'SUPPLIER_VERIFY', $1, $2, $3, $4)`,
    [decision, reasonCode, input.procurementId, `suppliers/${input.supplierId}`],
  );

  const verificationRef =
    midnightTxHash !== undefined
      ? `midnight_preview_tx:${midnightTxHash}`
      : `midnight_simulated_${challenge.id.slice(0, 8)}_${now.getTime().toString(16)}`;

  // Persist append-only verification evidence if migration 0006 is applied
  try {
    await db.query(
      `INSERT INTO midnight_verifications
         (procurement_id, owner_id, supplier_id, credential_issuer, credential_expiry,
          verification_level, verification_mode, preview_tx_hash, contract_address,
          challenge_nonce, verified_at, valid, failure_reason, verification_reference)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        input.procurementId,
        input.ownerId,
        input.supplierId,
        ALLOWLISTED_ISSUER_REF,
        credentialExpiryIso ? new Date(credentialExpiryIso) : null,
        verificationLevel,
        verificationMode,
        midnightTxHash ?? null,
        contractAddress ?? null,
        challenge.nonce,
        now,
        isValid,
        failureReason ?? null,
        verificationRef,
      ],
    );
  } catch (err: unknown) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode !== "42P01") throw err;
  }

  const levelUiLabel = verificationLevel === 1 ? MIDNIGHT_LEVEL_1_UI_LABEL : MIDNIGHT_LEVEL_2_UI_LABEL;

  return {
    kind: "VERIFIED",
    data: {
      mode: "verify",
      valid: isValid,
      supplier_id: input.supplierId,
      issuer_ref: ALLOWLISTED_ISSUER_REF,
      verification_reference: verificationRef,
      fallback_label: fallbackLabel,
      verification_mode: verificationMode,
      verification_level: verificationLevel,
      verification_level_label: levelUiLabel,
      verified_at: now.toISOString(),
      challenge_nonce: challenge.nonce,
      ...(credentialExpiryIso ? { credential_expiry: credentialExpiryIso } : {}),
      ...(contractAddress ? { contract_address: contractAddress } : {}),
      ...(midnightTxHash ? { midnight_tx_hash: midnightTxHash } : {}),
      ...(failureReason ? { reason: failureReason } : {}),
    },
  };
}

export async function listMidnightVerifications(
  db: Queryable,
  ownerId: string,
  procurementId: string,
): Promise<MidnightVerificationEvidence[]> {
  try {
    const res = await db.query(
      `SELECT mv.id, mv.procurement_id, mv.supplier_id, s.name AS supplier_name,
              mv.credential_issuer, mv.credential_expiry, mv.verification_level,
              mv.verification_mode, mv.preview_tx_hash, mv.contract_address,
              mv.challenge_nonce, mv.verified_at, mv.valid, mv.failure_reason,
              mv.verification_reference
         FROM midnight_verifications mv
         LEFT JOIN suppliers s ON s.id = mv.supplier_id
        WHERE mv.procurement_id = $1 AND mv.owner_id = $2
        ORDER BY mv.verified_at DESC
        LIMIT 20`,
      [procurementId.toLowerCase(), ownerId],
    );
    return res.rows.map((r) => {
      const level = Number(r.verification_level) === 1 ? 1 : 2;
      return {
        id: String(r.id),
        procurement_id: String(r.procurement_id),
        supplier_id: String(r.supplier_id),
        supplier_name: typeof r.supplier_name === "string" ? r.supplier_name : null,
        credential_issuer: String(r.credential_issuer),
        credential_expiry:
          r.credential_expiry instanceof Date
            ? r.credential_expiry.toISOString()
            : typeof r.credential_expiry === "string"
              ? r.credential_expiry
              : null,
        verification_level: level,
        verification_level_label: level === 1 ? MIDNIGHT_LEVEL_1_UI_LABEL : MIDNIGHT_LEVEL_2_UI_LABEL,
        verification_mode:
          r.verification_mode === "midnight_preview_zk" ? "midnight_preview_zk" : "simulated_fallback",
        preview_tx_hash: typeof r.preview_tx_hash === "string" ? r.preview_tx_hash : null,
        contract_address: typeof r.contract_address === "string" ? r.contract_address : null,
        challenge_nonce: String(r.challenge_nonce),
        verified_at: r.verified_at instanceof Date ? r.verified_at.toISOString() : String(r.verified_at),
        valid: Boolean(r.valid),
        failure_reason: typeof r.failure_reason === "string" ? r.failure_reason : null,
        verification_reference: String(r.verification_reference),
      };
    });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === "42P01") return [];
    throw err;
  }
}

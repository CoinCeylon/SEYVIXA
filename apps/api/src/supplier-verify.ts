// T5.5: POST /api/suppliers/:id/verify (Blueprint 6.6, 7, 13; guide Section 4.3).
// Two modes on one endpoint:
//  1. Without a proof: issue single-use challenge bound to (procurement_id, supplier_id) with short TTL.
//  2. With a proof: verify zero-knowledge proof against challenge, subject binding, issuer allowlist, and expiry.
// Atomically marks challenge used to prevent replay attacks across procurements.

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { idSchema } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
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
  readonly reason?: string;
}

export interface MidnightProofVerifier {
  verify(input: MidnightProofVerifyInput): Promise<MidnightProofVerifyOutput>;
}

/**
 * Real Midnight Preview testnet indexer verifier for `contracts/midnight/eligibility/supplier_eligibility.compact`.
 * Queries the Preview GraphQL indexer for the submitted `tx_hash`, confirms execution against the deployed
 * contract address, and verifies public ledger outputs (`last_verified_supplier`, `last_challenge_nonce`).
 * Fails closed on any network, schema, or contract-state mismatch.
 */
export function createMidnightPreviewVerifier(config: {
  readonly indexerUrl: string;
  readonly contractAddress: string;
  readonly fetch?: typeof globalThis.fetch;
}): MidnightProofVerifier {
  const fetchFn = config.fetch ?? globalThis.fetch;
  const endpoint = config.indexerUrl.trim();
  const expectedContract = config.contractAddress.trim().toLowerCase();

  return {
    async verify(input: MidnightProofVerifyInput): Promise<MidnightProofVerifyOutput> {
      const rawTxHash = String(input.proof.tx_hash ?? input.proof.midnight_tx_hash ?? "").trim().toLowerCase();
      if (!HEX_64_RE.test(rawTxHash)) {
        return {
          valid: false,
          level: 1,
          reason: "Midnight Preview verification requires a valid 64-hex tx_hash in proof.",
        };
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
      try {
        const res = await fetchFn(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, variables: { hash: rawTxHash } }),
        });
        if (!res.ok) {
          return {
            valid: false,
            level: 1,
            reason: `Midnight Preview indexer returned HTTP ${String(res.status)}.`,
          };
        }
        body = await res.json();
      } catch {
        return {
          valid: false,
          level: 1,
          reason: "Midnight Preview indexer unreachable (fail closed).",
        };
      }

      const txs = (body as { data?: { transactions?: Array<{ hash?: string; contractActions?: Array<{ address?: string; state?: unknown }> }> } })?.data?.transactions;
      if (!Array.isArray(txs) || txs.length === 0) {
        return {
          valid: false,
          level: 1,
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
          reason: "Midnight Preview transaction does not target the configured eligibility contract.",
        };
      }

      const stateStr =
        typeof matchingAction.state === "string"
          ? matchingAction.state.toLowerCase()
          : JSON.stringify(matchingAction.state ?? "").toLowerCase();
      const supplierHex = Buffer.from(input.supplierId, "utf8").toString("hex");
      const hasSupplier =
        stateStr.includes(input.supplierId.toLowerCase()) || stateStr.includes(supplierHex);
      const hasNonce = stateStr.includes(input.challengeNonce.toLowerCase());

      if (!hasSupplier || !hasNonce) {
        return {
          valid: false,
          level: 1,
          reason: "Midnight Preview contract state does not bind both supplier_id and single-use challenge_nonce.",
        };
      }

      return {
        valid: true,
        level: 1,
        txHash: rawTxHash,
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
  let fallbackLabel = MIDNIGHT_LEVEL_2_LABEL;
  let midnightTxHash: string | undefined;

  if (input.midnightVerifier !== undefined) {
    const zkResult = await input.midnightVerifier.verify({
      supplierId: input.supplierId,
      challengeNonce: challenge.nonce,
      proof: input.proof,
      verificationTime,
    });
    isValid = zkResult.valid;
    failureReason = zkResult.reason;
    if (zkResult.level === 1) {
      verificationMode = "midnight_preview_zk";
      fallbackLabel = MIDNIGHT_LEVEL_1_LABEL;
      midnightTxHash = zkResult.txHash;
    }
  } else {
    const proofSubjectId = String(input.proof.subject_id ?? input.proof.supplier_id ?? "");
    const proofIssuerRef = String(input.proof.issuer_ref ?? input.proof.issuer ?? "");
    const proofChallenge = String(input.proof.challenge_nonce ?? input.proof.challenge ?? "");
    const proofExpiryDate = input.proof.expiry_date ? new Date(String(input.proof.expiry_date)) : null;

    // Assertion 1: Subject binding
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
      ...(midnightTxHash ? { midnight_tx_hash: midnightTxHash } : {}),
      ...(failureReason ? { reason: failureReason } : {}),
    },
  };
}

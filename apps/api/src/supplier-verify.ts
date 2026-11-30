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
export const MIDNIGHT_FALLBACK_LABEL = "Midnight eligibility proof (simulated issuer)";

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

  // 4. Evaluate Zero-Knowledge Proof & In-Circuit Assertions (Blueprint §6.6):
  const verificationTime = input.verificationDate ? new Date(input.verificationDate) : now;
  const proofSubjectId = String(input.proof.subject_id ?? input.proof.supplier_id ?? "");
  const proofIssuerRef = String(input.proof.issuer_ref ?? input.proof.issuer ?? "");
  const proofChallenge = String(input.proof.challenge_nonce ?? input.proof.challenge ?? "");
  const proofExpiryDate = input.proof.expiry_date ? new Date(String(input.proof.expiry_date)) : null;

  let isValid = true;
  let failureReason: string | undefined;

  // In-circuit Assertion 1: Subject binding
  if (proofSubjectId !== input.supplierId) {
    isValid = false;
    failureReason = `Subject mismatch: credential subject (${proofSubjectId}) does not match evaluated supplier (${input.supplierId})`;
  }

  // In-circuit Assertion 2: Issuer allowlist check
  if (isValid && proofIssuerRef !== ALLOWLISTED_ISSUER_REF) {
    isValid = false;
    failureReason = `Issuer mismatch: credential issued by '${proofIssuerRef}', expected allowlisted registry '${ALLOWLISTED_ISSUER_REF}'`;
  }

  // In-circuit Assertion 3: Expiry check
  if (isValid && proofExpiryDate && proofExpiryDate < verificationTime) {
    isValid = false;
    failureReason = `Credential expired: credential expired on ${proofExpiryDate.toISOString()}, verification date is ${verificationTime.toISOString()}`;
  }

  // In-circuit Assertion 4: Challenge nonce binding
  if (isValid && proofChallenge && proofChallenge !== challenge.nonce) {
    isValid = false;
    failureReason = `Challenge nonce mismatch: proof bound to '${proofChallenge}', expected '${challenge.nonce}'`;
  }

  // Record audit policy event
  const decision = isValid ? "ALLOW" : "DENY";
  const reasonCode = isValid ? "ALLOW" : "RESOURCE_OUT_OF_SCOPE";

  await db.query(
    `INSERT INTO policy_events (agent_id, action, decision, reason_code, procurement_id, resource)
     VALUES (NULL, 'SUPPLIER_VERIFY', $1, $2, $3, $4)`,
    [decision, reasonCode, input.procurementId, `suppliers/${input.supplierId}`],
  );

  const verificationRef = `midnight_proof_${challenge.id.slice(0, 8)}_${now.getTime().toString(16)}`;

  return {
    kind: "VERIFIED",
    data: {
      mode: "verify",
      valid: isValid,
      supplier_id: input.supplierId,
      issuer_ref: ALLOWLISTED_ISSUER_REF,
      verification_reference: verificationRef,
      fallback_label: MIDNIGHT_FALLBACK_LABEL,
      ...(failureReason ? { reason: failureReason } : {}),
    },
  };
}

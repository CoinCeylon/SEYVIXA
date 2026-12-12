// Standalone Midnight eligibility-credential verifier (no API, no database, no network).
//
// WHAT THIS VERIFIES: that an issuer-signed eligibility credential is authentic, unexpired, bound to the expected
// supplier and challenge, signed by a key that the pinned issuer registry trusted at issuance time, and not revoked
// per a fresh signed revocation list. It uses only `node:crypto` (Ed25519) and RFC 8785 canonical JSON.
//
// WHAT THIS DOES NOT VERIFY: Midnight zero-knowledge proofs or on-chain state. Without an injected on-chain check
// the best possible outcome is `VERIFICATION_INCOMPLETE` with `credential_status: "CREDENTIAL_VALID"` and
// `onchain_status: "NOT_CHECKED"`. `PROOF_VERIFIED` is returned only when an on-chain checker was supplied AND passed.

import { createHash, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { canonicalize } from "../../../packages/shared/src/canonical.ts";

export type MidnightVerifierOutcome =
  | "PROOF_VERIFIED"
  | "PROOF_INVALID"
  | "ISSUER_UNTRUSTED"
  | "CREDENTIAL_EXPIRED"
  | "REVOCATION_UNAVAILABLE"
  | "VERIFICATION_INCOMPLETE";

export interface EligibilityCredential {
  readonly schema: string;
  readonly credential_id: string;
  readonly issuer_id: string;
  readonly issuer_key_fingerprint: string;
  readonly subject_id: string;
  readonly challenge_nonce: string;
  readonly attribute_commitment: string;
  readonly issued_at: string;
  readonly expires_at: string;
  readonly signature: string;
}

export interface RegistryKey {
  /** sha256(SPKI DER) hex — the fingerprint carried in credentials. */
  readonly key_id: string;
  readonly public_key_spki_b64url: string;
  readonly status: "ACTIVE" | "RETIRED" | "REVOKED";
  readonly valid_from: string;
  /** Exclusive end of the issuance window (set on rotation / retirement). */
  readonly valid_until?: string;
}

export interface IssuerRegistry {
  readonly schema: "midnight-issuer-registry.v1";
  readonly version: number;
  readonly issuers: readonly { readonly issuer_id: string; readonly keys: readonly RegistryKey[] }[];
}

export interface RevocationList {
  readonly schema: "midnight-revocation-list.v1";
  readonly issuer_id: string;
  readonly key_id: string;
  readonly issued_at: string;
  readonly next_update: string;
  readonly revoked: readonly { readonly credential_id: string; readonly revoked_at: string; readonly reason: string }[];
  readonly signature: string;
}

export interface OnchainCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface MidnightVerifyInput {
  readonly credential: unknown;
  readonly registry: unknown;
  /** Operator-pinned sha256 hex of canonical(registry), published through an independent channel. */
  readonly trustedRegistryFingerprint: string;
  readonly revocationList: unknown | null;
  readonly expectedSubjectId: string;
  readonly expectedChallengeNonce: string;
  readonly now: Date;
  /** Challenge nonces already consumed by the caller's replay store. */
  readonly consumedChallengeNonces?: ReadonlySet<string>;
  /** Optional independent on-chain check (e.g. indexer + compiled-contract decoder). Never defaulted. */
  readonly onchainCheck?: () => Promise<OnchainCheckResult>;
}

export interface MidnightVerifyResult {
  readonly outcome: MidnightVerifierOutcome;
  readonly code: string;
  readonly reason: string;
  readonly credential_status: "CREDENTIAL_VALID" | "CREDENTIAL_NOT_ESTABLISHED";
  readonly onchain_status: "VERIFIED" | "FAILED" | "NOT_CHECKED";
}

const HEX_64 = /^[0-9a-f]{64}$/i;
const CRED_FIELDS = [
  "schema",
  "credential_id",
  "issuer_id",
  "issuer_key_fingerprint",
  "subject_id",
  "challenge_nonce",
  "attribute_commitment",
  "issued_at",
  "expires_at",
  "signature",
] as const;

function result(
  outcome: MidnightVerifierOutcome,
  code: string,
  reason: string,
  credentialOk = false,
  onchain: MidnightVerifyResult["onchain_status"] = "NOT_CHECKED",
): MidnightVerifyResult {
  return {
    outcome,
    code,
    reason,
    credential_status: credentialOk ? "CREDENTIAL_VALID" : "CREDENTIAL_NOT_ESTABLISHED",
    onchain_status: onchain,
  };
}

export function registryFingerprint(registry: unknown): string {
  return createHash("sha256").update(canonicalize(registry as never), "utf8").digest("hex");
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function parseCredential(v: unknown): EligibilityCredential | null {
  if (!isRecord(v)) return null;
  const keys = Object.keys(v);
  if (keys.length !== CRED_FIELDS.length || !CRED_FIELDS.every((k) => typeof v[k] === "string")) return null;
  return v as unknown as EligibilityCredential;
}

function parseRegistry(v: unknown): IssuerRegistry | null {
  if (!isRecord(v) || v.schema !== "midnight-issuer-registry.v1" || !Array.isArray(v.issuers)) return null;
  return v as unknown as IssuerRegistry;
}

function ed25519Verify(spkiB64Url: string, payload: string, sigB64Url: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(spkiB64Url, "base64url"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ed25519") return false;
    return cryptoVerify(null, Buffer.from(payload, "utf8"), key, Buffer.from(sigB64Url, "base64url"));
  } catch {
    return false;
  }
}

function fingerprintOfSpki(spkiB64Url: string): string | null {
  try {
    return createHash("sha256").update(Buffer.from(spkiB64Url, "base64url")).digest("hex");
  } catch {
    return null;
  }
}

function credentialPayload(c: EligibilityCredential): string {
  return canonicalize({
    schema: c.schema,
    credential_id: c.credential_id,
    issuer_id: c.issuer_id,
    issuer_key_fingerprint: c.issuer_key_fingerprint,
    subject_id: c.subject_id,
    challenge_nonce: c.challenge_nonce,
    attribute_commitment: c.attribute_commitment,
    issued_at: c.issued_at,
    expires_at: c.expires_at,
  });
}

function revocationPayload(l: RevocationList): string {
  return canonicalize({
    schema: l.schema,
    issuer_id: l.issuer_id,
    key_id: l.key_id,
    issued_at: l.issued_at,
    next_update: l.next_update,
    revoked: l.revoked,
  } as never);
}

export async function verifyMidnightEligibility(input: MidnightVerifyInput): Promise<MidnightVerifyResult> {
  const cred = parseCredential(input.credential);
  if (!cred || cred.schema !== "midnight-eligibility-cred.v1") {
    return result("PROOF_INVALID", "INVALID_SCHEMA", "Credential is missing fields or has an unsupported schema.");
  }

  // 1. Registry authenticity: pinned fingerprint must match the supplied registry exactly.
  const registry = parseRegistry(input.registry);
  if (!registry || !HEX_64.test(input.trustedRegistryFingerprint)) {
    return result("ISSUER_UNTRUSTED", "REGISTRY_INVALID", "Issuer registry is missing, malformed, or no pinned fingerprint was supplied.");
  }
  if (registryFingerprint(registry) !== input.trustedRegistryFingerprint.toLowerCase()) {
    return result("ISSUER_UNTRUSTED", "REGISTRY_FINGERPRINT_MISMATCH", "Issuer registry does not match the pinned fingerprint.");
  }

  // 2. Issuer and key trust at issuance time.
  const issuer = registry.issuers.find((i) => i.issuer_id === cred.issuer_id);
  const key = issuer?.keys.find((k) => k.key_id === cred.issuer_key_fingerprint);
  if (!issuer || !key) {
    return result("ISSUER_UNTRUSTED", "ISSUER_OR_KEY_UNKNOWN", "Issuer or signing key is not in the pinned registry.");
  }
  if (fingerprintOfSpki(key.public_key_spki_b64url) !== key.key_id) {
    return result("ISSUER_UNTRUSTED", "REGISTRY_KEY_INCONSISTENT", "Registry key_id does not equal the SHA-256 of its public key.");
  }
  if (key.status === "REVOKED") {
    return result("ISSUER_UNTRUSTED", "ISSUER_KEY_REVOKED", "Issuer signing key is revoked.");
  }
  const issuedMs = Date.parse(cred.issued_at);
  const expiresMs = Date.parse(cred.expires_at);
  if (!Number.isFinite(issuedMs) || !Number.isFinite(expiresMs) || expiresMs <= issuedMs) {
    return result("PROOF_INVALID", "INVALID_VALIDITY_WINDOW", "Credential issued_at/expires_at are invalid.");
  }
  const fromMs = Date.parse(key.valid_from);
  const untilMs = key.valid_until === undefined ? Number.POSITIVE_INFINITY : Date.parse(key.valid_until);
  if (!(issuedMs >= fromMs && issuedMs < untilMs)) {
    return result("ISSUER_UNTRUSTED", "KEY_NOT_VALID_AT_ISSUANCE", "Signing key was not valid when the credential was issued.");
  }

  // 3. Signature.
  if (!ed25519Verify(key.public_key_spki_b64url, credentialPayload(cred), cred.signature)) {
    return result("PROOF_INVALID", "INVALID_SIGNATURE", "Credential signature verification failed (tampered or wrong key).");
  }

  // 4. Expiry.
  if (expiresMs <= input.now.getTime()) {
    return result("CREDENTIAL_EXPIRED", "CREDENTIAL_EXPIRED", "Credential has expired.");
  }

  // 5. Subject and challenge binding, replay.
  if (cred.subject_id !== input.expectedSubjectId) {
    return result("PROOF_INVALID", "SUBJECT_MISMATCH", "Credential subject does not match the expected supplier.");
  }
  if (!HEX_64.test(cred.challenge_nonce) || cred.challenge_nonce.toLowerCase() !== input.expectedChallengeNonce.toLowerCase()) {
    return result("PROOF_INVALID", "CHALLENGE_NONCE_MISMATCH", "Credential is not bound to the expected challenge nonce.");
  }
  if (input.consumedChallengeNonces?.has(cred.challenge_nonce.toLowerCase())) {
    return result("PROOF_INVALID", "CHALLENGE_REPLAYED", "Challenge nonce was already consumed.");
  }

  // 6. Revocation: a fresh, correctly signed list is mandatory (fail closed when unavailable or stale).
  const list = input.revocationList;
  if (!isRecord(list) || list.schema !== "midnight-revocation-list.v1" || !Array.isArray(list.revoked)) {
    return result("REVOCATION_UNAVAILABLE", "REVOCATION_LIST_MISSING", "No valid revocation list supplied.");
  }
  const rl = list as unknown as RevocationList;
  const rlKey = issuer.keys.find((k) => k.key_id === rl.key_id);
  if (rl.issuer_id !== cred.issuer_id || !rlKey || rlKey.status === "REVOKED") {
    return result("REVOCATION_UNAVAILABLE", "REVOCATION_LIST_UNTRUSTED", "Revocation list is not from a trusted key of this issuer.");
  }
  if (!ed25519Verify(rlKey.public_key_spki_b64url, revocationPayload(rl), String(rl.signature))) {
    return result("REVOCATION_UNAVAILABLE", "REVOCATION_LIST_SIGNATURE_INVALID", "Revocation list signature is invalid.");
  }
  const nextUpdate = Date.parse(rl.next_update);
  if (!Number.isFinite(nextUpdate) || nextUpdate <= input.now.getTime()) {
    return result("REVOCATION_UNAVAILABLE", "REVOCATION_LIST_STALE", "Revocation list is stale (past next_update).");
  }
  if (rl.revoked.some((r) => r.credential_id === cred.credential_id)) {
    return result("PROOF_INVALID", "CREDENTIAL_REVOKED", "Credential has been revoked by the issuer.", true);
  }

  // 7. Optional independent on-chain check. Absent => cannot claim proof verification.
  if (!input.onchainCheck) {
    return result(
      "VERIFICATION_INCOMPLETE",
      "ONCHAIN_NOT_CHECKED",
      "Issuer credential is valid, but no independent Midnight on-chain/proof check was performed.",
      true,
      "NOT_CHECKED",
    );
  }
  let onchain: OnchainCheckResult;
  try {
    onchain = await input.onchainCheck();
  } catch {
    return result("VERIFICATION_INCOMPLETE", "ONCHAIN_CHECK_ERROR", "On-chain check could not be completed.", true, "NOT_CHECKED");
  }
  if (!onchain.ok) {
    return result("PROOF_INVALID", "ONCHAIN_CHECK_FAILED", onchain.reason ?? "On-chain check failed.", true, "FAILED");
  }
  return result("PROOF_VERIFIED", "OK", "Credential and independent on-chain check both verified.", true, "VERIFIED");
}

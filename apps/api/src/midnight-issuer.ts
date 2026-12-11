// Workstream 2 — Real Cryptographic Midnight Credential Issuer & Fail-Closed Adapter.
//
// Security & Privacy Rules:
// - Issuer private key is NEVER stored in the repository, database, or client bundle.
//   In production/testnet it MUST come from environment (`MIDNIGHT_ISSUER_PRIVATE_KEY`,
//   PKCS#8 DER base64url) or an external HSM/KMS signer.
// - Zero PII or business secrets ever appear on-chain, in credential envelopes, or in logs:
//   only `credential_id`, `subject_id` (UUID), `issuer_id`, `issued_at`, `expires_at`,
//   `challenge_nonce`, and a salted SHA-256 `attribute_commitment` are signed/published.
// - Adapter stays strictly FAIL-CLOSED: missing contract address, wrong nonce, replayed
//   challenge, expired credential, revoked credential, or invalid signature ALWAYS returns
//   `valid: false` (and never claims Level 1 without real Midnight Preview verification).

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  randomUUID,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import { canonicalize } from "@seyvixa/shared";
import {
  createMidnightPreviewVerifier,
  type MidnightProofVerifyInput,
  type MidnightProofVerifyOutput,
  type MidnightProofVerifier,
} from "./supplier-verify.ts";

export interface IssuedEligibilityCredential {
  readonly schema: "midnight-eligibility-cred.v1";
  readonly credential_id: string;
  readonly issuer_id: string;
  readonly issuer_key_fingerprint: string;
  readonly subject_id: string;
  readonly challenge_nonce: string;
  /** Salted SHA-256 commitment over off-chain KYB attributes (zero PII on-chain or in logs). */
  readonly attribute_commitment: string;
  readonly issued_at: string;
  readonly expires_at: string;
  /** Base64url Ed25519 signature over RFC 8785 canonical JSON of all fields except `signature`. */
  readonly signature: string;
}

export interface RevocationEntry {
  readonly credential_id: string;
  readonly revoked_at: string;
  readonly reason: string;
}

export interface CredentialIssuerConfig {
  readonly issuerId: string;
  /** PKCS#8 DER private key in base64url (from env `MIDNIGHT_ISSUER_PRIVATE_KEY` only). */
  readonly privateKeyDerBase64Url: string;
  readonly defaultTtlMs?: number;
}

const HEX_64_RE = /^[0-9a-f]{64}$/i;

function computePublicKeyFingerprint(publicKey: KeyObject): string {
  const spki = publicKey.export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("hex");
}

function canonicalPayloadWithoutSig(cred: Omit<IssuedEligibilityCredential, "signature">): string {
  return canonicalize({
    schema: cred.schema,
    credential_id: cred.credential_id,
    issuer_id: cred.issuer_id,
    issuer_key_fingerprint: cred.issuer_key_fingerprint,
    subject_id: cred.subject_id,
    challenge_nonce: cred.challenge_nonce,
    attribute_commitment: cred.attribute_commitment,
    issued_at: cred.issued_at,
    expires_at: cred.expires_at,
  });
}

/**
 * Computes a salted SHA-256 commitment over private off-chain supplier attributes.
 * Neither the raw attributes nor the salt are ever placed in the credential or on-chain.
 */
export function commitPrivateAttributes(
  privateAttributes: Record<string, string | number | boolean>,
  saltHex: string = randomBytes(32).toString("hex"),
): { readonly commitment: string; readonly saltHex: string } {
  const canonical = canonicalize(privateAttributes);
  const commitment = createHash("sha256")
    .update(`seyvixa-midnight-attr-v1:${saltHex}:${canonical}`, "utf8")
    .digest("hex");
  return { commitment, saltHex };
}

export interface MidnightCredentialIssuer {
  readonly issuerId: string;
  readonly publicKeySpkiBase64Url: string;
  readonly publicKeyFingerprint: string;
  issueCredential(input: {
    readonly subjectId: string;
    readonly challengeNonce: string;
    readonly attributeCommitment: string;
    readonly ttlMs?: number;
    readonly now?: Date;
  }): IssuedEligibilityCredential;
  revokeCredential(credentialId: string, reason: string, now?: Date): RevocationEntry;
  isRevoked(credentialId: string): boolean;
  listRevocations(): readonly RevocationEntry[];
  verifyPresentation(input: {
    readonly credential: IssuedEligibilityCredential;
    readonly expectedSubjectId: string;
    readonly expectedChallengeNonce: string;
    readonly now?: Date;
  }): { readonly ok: true } | { readonly ok: false; readonly code: string; readonly reason: string };
}

/**
 * Creates an Ed25519 Midnight credential issuer with in-memory revocation & replay tracking.
 * Fails closed if the private key is missing, placeholder, or invalid PKCS#8 Ed25519 DER.
 */
export function createMidnightCredentialIssuer(config: CredentialIssuerConfig): MidnightCredentialIssuer {
  const rawKey = config.privateKeyDerBase64Url.trim();
  if (!rawKey || rawKey.startsWith("REPLACE_ME")) {
    throw new Error("MIDNIGHT_ISSUER_PRIVATE_KEY is missing or placeholder (fail closed).");
  }
  const privateKey = createPrivateKey({
    key: Buffer.from(rawKey, "base64url"),
    format: "der",
    type: "pkcs8",
  });
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("MIDNIGHT_ISSUER_PRIVATE_KEY must be an Ed25519 PKCS#8 key.");
  }
  const publicKey = createPublicKey(privateKey);
  const publicKeySpkiBase64Url = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  const publicKeyFingerprint = computePublicKeyFingerprint(publicKey);
  const defaultTtlMs = config.defaultTtlMs ?? 30 * 24 * 60 * 60 * 1000;

  const revocations = new Map<string, RevocationEntry>();
  const consumedNonces = new Set<string>();

  return {
    issuerId: config.issuerId,
    publicKeySpkiBase64Url,
    publicKeyFingerprint,

    issueCredential(input) {
      if (!HEX_64_RE.test(input.challengeNonce)) {
        throw new Error("challengeNonce must be 64-hex.");
      }
      if (!HEX_64_RE.test(input.attributeCommitment)) {
        throw new Error("attributeCommitment must be 64-hex SHA-256.");
      }
      const now = input.now ?? new Date();
      const ttl = input.ttlMs ?? defaultTtlMs;
      const body: Omit<IssuedEligibilityCredential, "signature"> = {
        schema: "midnight-eligibility-cred.v1",
        credential_id: randomUUID(),
        issuer_id: config.issuerId,
        issuer_key_fingerprint: publicKeyFingerprint,
        subject_id: input.subjectId,
        challenge_nonce: input.challengeNonce.toLowerCase(),
        attribute_commitment: input.attributeCommitment.toLowerCase(),
        issued_at: now.toISOString(),
        expires_at: new Date(now.getTime() + ttl).toISOString(),
      };
      const canonical = canonicalPayloadWithoutSig(body);
      const sig = cryptoSign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64url");
      return { ...body, signature: sig };
    },

    revokeCredential(credentialId, reason, now = new Date()) {
      const entry: RevocationEntry = {
        credential_id: credentialId,
        revoked_at: now.toISOString(),
        reason,
      };
      revocations.set(credentialId, entry);
      return entry;
    },

    isRevoked(credentialId) {
      return revocations.has(credentialId);
    },

    listRevocations() {
      return [...revocations.values()];
    },

    verifyPresentation(input) {
      const { credential, expectedSubjectId, expectedChallengeNonce } = input;
      const now = input.now ?? new Date();

      if (credential.schema !== "midnight-eligibility-cred.v1") {
        return { ok: false, code: "INVALID_SCHEMA", reason: "Unsupported credential schema." };
      }
      if (credential.issuer_id !== config.issuerId || credential.issuer_key_fingerprint !== publicKeyFingerprint) {
        return { ok: false, code: "UNTRUSTED_ISSUER", reason: "Credential issuer or key fingerprint not allowlisted." };
      }
      if (credential.subject_id !== expectedSubjectId) {
        return { ok: false, code: "SUBJECT_MISMATCH", reason: "Credential subject_id does not match supplier." };
      }
      if (credential.challenge_nonce.toLowerCase() !== expectedChallengeNonce.toLowerCase()) {
        return { ok: false, code: "CHALLENGE_NONCE_MISMATCH", reason: "Credential is not bound to the active challenge nonce." };
      }
      const expMs = Date.parse(credential.expires_at);
      if (!Number.isFinite(expMs) || expMs <= now.getTime()) {
        return { ok: false, code: "CREDENTIAL_EXPIRED", reason: "Credential has expired." };
      }
      if (revocations.has(credential.credential_id)) {
        return { ok: false, code: "CREDENTIAL_REVOKED", reason: "Credential has been revoked by issuer." };
      }
      if (consumedNonces.has(credential.challenge_nonce.toLowerCase())) {
        return { ok: false, code: "CHALLENGE_REPLAYED", reason: "Challenge nonce was already consumed (replay blocked)." };
      }

      const canonical = canonicalPayloadWithoutSig(credential);
      let sigValid = false;
      try {
        sigValid = cryptoVerify(
          null,
          Buffer.from(canonical, "utf8"),
          publicKey,
          Buffer.from(credential.signature, "base64url"),
        );
      } catch {
        sigValid = false;
      }
      if (!sigValid) {
        return { ok: false, code: "INVALID_SIGNATURE", reason: "Credential Ed25519 signature verification failed (tampered)." };
      }

      consumedNonces.add(credential.challenge_nonce.toLowerCase());
      return { ok: true };
    },
  };
}

/**
 * Loads the Midnight issuer from environment (`MIDNIGHT_ISSUER_PRIVATE_KEY`).
 * Returns `null` (fail closed) when credentials are unset — never falls back to a hardcoded key.
 */
export function loadMidnightIssuerFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MidnightCredentialIssuer | null {
  const key = env.MIDNIGHT_ISSUER_PRIVATE_KEY?.trim();
  if (!key || key.startsWith("REPLACE_ME")) return null;
  const issuerId = env.MIDNIGHT_ISSUER_ID?.trim() || "SEYVIXA Accredited Hospitality Issuer";
  return createMidnightCredentialIssuer({ issuerId, privateKeyDerBase64Url: key });
}

/**
 * Fail-closed MidnightProofVerifier combining:
 * 1. Cryptographic issuer presentation check (signature, challenge nonce, expiry, revocation, replay).
 * 2. Live Midnight Preview indexer check (`createMidnightPreviewVerifier`).
 * If contractAddress or indexerUrl is missing, fails closed at Level 2 (never returns valid Level 1).
 */
export function createFailClosedMidnightIssuerVerifier(config: {
  readonly issuer: MidnightCredentialIssuer;
  readonly indexerUrl?: string;
  readonly contractAddress?: string;
  readonly fetch?: typeof globalThis.fetch;
}): MidnightProofVerifier {
  const hasLiveConfig = Boolean(config.indexerUrl?.trim() && config.contractAddress?.trim());
  const previewVerifier = hasLiveConfig
    ? createMidnightPreviewVerifier({
        indexerUrl: config.indexerUrl!,
        contractAddress: config.contractAddress!,
        allowlistedIssuerRef: config.issuer.issuerId,
        fetch: config.fetch,
      })
    : null;

  return {
    async verify(input: MidnightProofVerifyInput): Promise<MidnightProofVerifyOutput> {
      const cred = input.proof.credential as IssuedEligibilityCredential | undefined;
      if (!cred || typeof cred !== "object") {
        return {
          valid: false,
          level: 2,
          reason: "Missing signed issuer credential in Midnight proof payload (fail closed).",
        };
      }

      const pres = config.issuer.verifyPresentation({
        credential: cred,
        expectedSubjectId: input.supplierId,
        expectedChallengeNonce: input.challengeNonce,
        now: input.verificationTime,
      });
      if (!pres.ok) {
        return {
          valid: false,
          level: 2,
          reason: `${pres.code}: ${pres.reason}`,
        };
      }

      if (!previewVerifier) {
        return {
          valid: false,
          level: 2,
          reason: "Midnight Preview contractAddress or indexerUrl not configured — staying at Level 2 Simulated (fail closed).",
        };
      }

      return previewVerifier.verify({
        ...input,
        proof: {
          ...input.proof,
          issuer_ref: cred.issuer_id,
          expiry_date: cred.expires_at,
        },
      });
    },
  };
}

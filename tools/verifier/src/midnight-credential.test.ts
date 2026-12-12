import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign as cryptoSign, type KeyObject } from "node:crypto";
import { describe, it } from "node:test";
import { canonicalize } from "../../../packages/shared/src/canonical.ts";
import {
  registryFingerprint,
  verifyMidnightEligibility,
  type IssuerRegistry,
  type MidnightVerifyInput,
} from "./midnight-credential.ts";

const SUPPLIER = "50000000-0000-4000-8000-00000000000a";
const OTHER_SUPPLIER = "50000000-0000-4000-8000-00000000000b";
const NONCE = "ab".repeat(32);
const NOW = new Date("2026-12-12T10:00:00.000Z");
const ISSUER = "SEYVIXA Test Issuer";

interface TestKey {
  readonly priv: KeyObject;
  readonly spki: string;
  readonly keyId: string;
}

function newKey(): TestKey {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const der = publicKey.export({ type: "spki", format: "der" });
  return { priv: privateKey, spki: der.toString("base64url"), keyId: createHash("sha256").update(der).digest("hex") };
}

function signCredential(key: TestKey, over: Record<string, string> = {}) {
  const body = {
    schema: "midnight-eligibility-cred.v1",
    credential_id: "11111111-1111-4111-8111-111111111111",
    issuer_id: ISSUER,
    issuer_key_fingerprint: key.keyId,
    subject_id: SUPPLIER,
    challenge_nonce: NONCE,
    attribute_commitment: "cd".repeat(32),
    issued_at: "2026-12-10T00:00:00.000Z",
    expires_at: "2027-01-10T00:00:00.000Z",
    ...over,
  };
  const signature = cryptoSign(null, Buffer.from(canonicalize(body), "utf8"), key.priv).toString("base64url");
  return { ...body, signature };
}

function signList(key: TestKey, over: Record<string, unknown> = {}) {
  const body = {
    schema: "midnight-revocation-list.v1",
    issuer_id: ISSUER,
    key_id: key.keyId,
    issued_at: "2026-12-12T09:00:00.000Z",
    next_update: "2026-12-13T09:00:00.000Z",
    revoked: [] as { credential_id: string; revoked_at: string; reason: string }[],
    ...over,
  };
  const signature = cryptoSign(null, Buffer.from(canonicalize(body as never), "utf8"), key.priv).toString("base64url");
  return { ...body, signature };
}

function registryFor(keys: { key: TestKey; status?: "ACTIVE" | "RETIRED" | "REVOKED"; from?: string; until?: string }[]): IssuerRegistry {
  return {
    schema: "midnight-issuer-registry.v1",
    version: 1,
    issuers: [
      {
        issuer_id: ISSUER,
        keys: keys.map((k) => ({
          key_id: k.key.keyId,
          public_key_spki_b64url: k.key.spki,
          status: k.status ?? "ACTIVE",
          valid_from: k.from ?? "2026-01-01T00:00:00.000Z",
          ...(k.until ? { valid_until: k.until } : {}),
        })),
      },
    ],
  };
}

function baseInput(key: TestKey, over: Partial<MidnightVerifyInput> = {}): MidnightVerifyInput {
  const registry = registryFor([{ key }]);
  return {
    credential: signCredential(key),
    registry,
    trustedRegistryFingerprint: registryFingerprint(registry),
    revocationList: signList(key),
    expectedSubjectId: SUPPLIER,
    expectedChallengeNonce: NONCE,
    now: NOW,
    ...over,
  };
}

describe("standalone Midnight credential verifier (no API, no DB)", () => {
  const key = newKey();

  it("valid credential WITHOUT an on-chain check is VERIFICATION_INCOMPLETE, never PROOF_VERIFIED", async () => {
    const r = await verifyMidnightEligibility(baseInput(key));
    assert.equal(r.outcome, "VERIFICATION_INCOMPLETE");
    assert.equal(r.code, "ONCHAIN_NOT_CHECKED");
    assert.equal(r.credential_status, "CREDENTIAL_VALID");
    assert.equal(r.onchain_status, "NOT_CHECKED");
  });

  it("PROOF_VERIFIED only when an injected on-chain check passes; failure and error are distinct", async () => {
    const ok = await verifyMidnightEligibility(baseInput(key, { onchainCheck: async () => ({ ok: true }) }));
    assert.equal(ok.outcome, "PROOF_VERIFIED");
    assert.equal(ok.onchain_status, "VERIFIED");

    const failed = await verifyMidnightEligibility(baseInput(key, { onchainCheck: async () => ({ ok: false, reason: "state mismatch" }) }));
    assert.equal(failed.outcome, "PROOF_INVALID");
    assert.equal(failed.onchain_status, "FAILED");

    const errored = await verifyMidnightEligibility(
      baseInput(key, {
        onchainCheck: async () => {
          throw new Error("indexer down");
        },
      }),
    );
    assert.equal(errored.outcome, "VERIFICATION_INCOMPLETE");
  });

  it("rejects an expired credential", async () => {
    const r = await verifyMidnightEligibility(baseInput(key, { now: new Date("2027-02-01T00:00:00.000Z"), revocationList: signList(key, { next_update: "2027-03-01T00:00:00.000Z" }) }));
    assert.equal(r.outcome, "CREDENTIAL_EXPIRED");
  });

  it("rejects a revoked credential", async () => {
    const list = signList(key, { revoked: [{ credential_id: "11111111-1111-4111-8111-111111111111", revoked_at: "2026-12-11T00:00:00.000Z", reason: "fraud" }] });
    const r = await verifyMidnightEligibility(baseInput(key, { revocationList: list }));
    assert.equal(r.outcome, "PROOF_INVALID");
    assert.equal(r.code, "CREDENTIAL_REVOKED");
  });

  it("fails closed (REVOCATION_UNAVAILABLE) when the list is missing, stale, forged, or from another issuer", async () => {
    assert.equal((await verifyMidnightEligibility(baseInput(key, { revocationList: null }))).outcome, "REVOCATION_UNAVAILABLE");

    const stale = signList(key, { next_update: "2026-12-12T09:59:59.000Z" });
    assert.equal((await verifyMidnightEligibility(baseInput(key, { revocationList: stale }))).code, "REVOCATION_LIST_STALE");

    const attacker = newKey();
    const forged = signList(attacker, { key_id: key.keyId });
    assert.equal((await verifyMidnightEligibility(baseInput(key, { revocationList: forged }))).code, "REVOCATION_LIST_SIGNATURE_INVALID");

    const otherIssuer = { ...signList(key), issuer_id: "Someone Else" };
    assert.equal((await verifyMidnightEligibility(baseInput(key, { revocationList: otherIssuer }))).outcome, "REVOCATION_UNAVAILABLE");
  });

  it("rejects a wrong issuer / unknown key / unpinned registry", async () => {
    const attacker = newKey();
    const forgedCred = signCredential(attacker, { issuer_key_fingerprint: attacker.keyId });
    assert.equal((await verifyMidnightEligibility(baseInput(key, { credential: forgedCred }))).outcome, "ISSUER_UNTRUSTED");

    const wrongIssuer = signCredential(key, { issuer_id: "Rogue Issuer" });
    assert.equal((await verifyMidnightEligibility(baseInput(key, { credential: wrongIssuer }))).outcome, "ISSUER_UNTRUSTED");

    const swappedRegistry = registryFor([{ key: attacker }]);
    const r = await verifyMidnightEligibility(baseInput(key, { registry: swappedRegistry }));
    assert.equal(r.code, "REGISTRY_FINGERPRINT_MISMATCH");
  });

  it("rejects the wrong supplier and the wrong challenge nonce", async () => {
    const s = await verifyMidnightEligibility(baseInput(key, { expectedSubjectId: OTHER_SUPPLIER }));
    assert.equal(s.code, "SUBJECT_MISMATCH");
    const n = await verifyMidnightEligibility(baseInput(key, { expectedChallengeNonce: "ef".repeat(32) }));
    assert.equal(n.code, "CHALLENGE_NONCE_MISMATCH");
  });

  it("rejects a replayed challenge nonce supplied by the caller's replay store", async () => {
    const r = await verifyMidnightEligibility(baseInput(key, { consumedChallengeNonces: new Set([NONCE]) }));
    assert.equal(r.code, "CHALLENGE_REPLAYED");
  });

  it("rejects a tampered credential (any signed field) and a tampered signature", async () => {
    const good = signCredential(key);
    for (const [field, value] of [
      ["subject_id", OTHER_SUPPLIER],
      ["expires_at", "2030-01-01T00:00:00.000Z"],
      ["attribute_commitment", "ee".repeat(32)],
      ["credential_id", "22222222-2222-4222-8222-222222222222"],
    ] as const) {
      const r = await verifyMidnightEligibility(baseInput(key, { credential: { ...good, [field]: value }, expectedSubjectId: field === "subject_id" ? OTHER_SUPPLIER : SUPPLIER }));
      assert.equal(r.code, "INVALID_SIGNATURE", `tamper ${field}`);
    }
    const flipped = { ...good, signature: `${good.signature.slice(0, -2)}${good.signature.endsWith("AA") ? "BB" : "AA"}` };
    assert.equal((await verifyMidnightEligibility(baseInput(key, { credential: flipped }))).code, "INVALID_SIGNATURE");
  });

  it("rejects malformed credentials (extra field, missing field)", async () => {
    const good = signCredential(key);
    assert.equal((await verifyMidnightEligibility(baseInput(key, { credential: { ...good, extra: "x" } }))).code, "INVALID_SCHEMA");
    const { signature: _s, ...missing } = good;
    assert.equal((await verifyMidnightEligibility(baseInput(key, { credential: missing }))).code, "INVALID_SCHEMA");
  });

  it("supports key rotation: old key valid for credentials issued in its window, not after retirement; revoked key never", async () => {
    const oldKey = newKey();
    const newKeyPair = newKey();
    const registry = registryFor([
      { key: oldKey, status: "RETIRED", from: "2026-01-01T00:00:00.000Z", until: "2026-12-11T00:00:00.000Z" },
      { key: newKeyPair, from: "2026-12-11T00:00:00.000Z" },
    ]);
    const fp = registryFingerprint(registry);
    const common = { registry, trustedRegistryFingerprint: fp, revocationList: signList(newKeyPair, { key_id: newKeyPair.keyId }) };

    const issuedBeforeRotation = signCredential(oldKey, { issued_at: "2026-12-10T00:00:00.000Z" });
    const a = await verifyMidnightEligibility(baseInput(newKeyPair, { ...common, credential: issuedBeforeRotation }));
    assert.equal(a.credential_status, "CREDENTIAL_VALID", "credential issued by the old key in its window stays valid");

    const issuedAfterRetirement = signCredential(oldKey, { issued_at: "2026-12-11T12:00:00.000Z" });
    const b = await verifyMidnightEligibility(baseInput(newKeyPair, { ...common, credential: issuedAfterRetirement }));
    assert.equal(b.code, "KEY_NOT_VALID_AT_ISSUANCE");

    const newCred = signCredential(newKeyPair, { issued_at: "2026-12-11T12:00:00.000Z" });
    const c = await verifyMidnightEligibility(baseInput(newKeyPair, { ...common, credential: newCred }));
    assert.equal(c.credential_status, "CREDENTIAL_VALID");

    const revokedReg = registryFor([{ key: oldKey, status: "REVOKED" }, { key: newKeyPair }]);
    const d = await verifyMidnightEligibility(
      baseInput(newKeyPair, { registry: revokedReg, trustedRegistryFingerprint: registryFingerprint(revokedReg), revocationList: signList(newKeyPair), credential: issuedBeforeRotation }),
    );
    assert.equal(d.code, "ISSUER_KEY_REVOKED");
  });

  it("rejects a registry whose key_id does not match its public key", async () => {
    const other = newKey();
    const registry: IssuerRegistry = {
      schema: "midnight-issuer-registry.v1",
      version: 1,
      issuers: [{ issuer_id: ISSUER, keys: [{ key_id: key.keyId, public_key_spki_b64url: other.spki, status: "ACTIVE", valid_from: "2026-01-01T00:00:00.000Z" }] }],
    };
    const r = await verifyMidnightEligibility(baseInput(key, { registry, trustedRegistryFingerprint: registryFingerprint(registry) }));
    assert.equal(r.code, "REGISTRY_KEY_INCONSISTENT");
  });
});

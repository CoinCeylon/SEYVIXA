// Workstream 2 — Midnight Credential Issuer & Fail-Closed Adapter Tests
// Covers: issue -> verify -> expire -> revoke -> replay -> tamper -> missing contract/env fail-closed.

import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  commitPrivateAttributes,
  createFailClosedMidnightIssuerVerifier,
  createMidnightCredentialIssuer,
  loadMidnightIssuerFromEnv,
} from "./midnight-issuer.ts";

function freshIssuer(issuerId = "SEYVIXA Accredited Issuer (Testnet)") {
  const { privateKey } = generateKeyPairSync("ed25519");
  const derB64Url = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url");
  return createMidnightCredentialIssuer({ issuerId, privateKeyDerBase64Url: derB64Url });
}

describe("WS2 — Midnight Credential Issuer & Fail-Closed Adapter", () => {
  it("fails closed when MIDNIGHT_ISSUER_PRIVATE_KEY is unset or placeholder", () => {
    assert.equal(loadMidnightIssuerFromEnv({}), null);
    assert.equal(loadMidnightIssuerFromEnv({ MIDNIGHT_ISSUER_PRIVATE_KEY: "REPLACE_ME" }), null);
    assert.throws(() =>
      createMidnightCredentialIssuer({ issuerId: "x", privateKeyDerBase64Url: "REPLACE_ME" }),
    );
  });

  it("commits private attributes with zero PII leaked into the credential envelope", () => {
    const issuer = freshIssuer();
    const supplierId = randomUUID();
    const nonce = randomBytes(32).toString("hex");
    const { commitment } = commitPrivateAttributes({
      tin_number: "LK-TAX-99887766",
      director_nic: "199012345678",
      bank_account: "001122334455",
    });
    const cred = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonce,
      attributeCommitment: commitment,
    });
    const serialized = JSON.stringify(cred);
    assert.ok(!serialized.includes("LK-TAX-99887766"), "Tax ID must never appear in credential");
    assert.ok(!serialized.includes("199012345678"), "NIC must never appear in credential");
    assert.ok(!serialized.includes("001122334455"), "Bank account must never appear in credential");
  });

  it("enforces full lifecycle: issue -> verify -> replay blocked -> expire -> revoke -> tamper", () => {
    const issuer = freshIssuer();
    const supplierId = randomUUID();
    const now = new Date("2026-12-11T12:00:00.000Z");
    const { commitment } = commitPrivateAttributes({ license_grade: "A+" });

    // 1. Issue & Verify
    const nonce1 = randomBytes(32).toString("hex");
    const cred1 = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonce1,
      attributeCommitment: commitment,
      ttlMs: 60_000,
      now,
    });
    const okRes = issuer.verifyPresentation({
      credential: cred1,
      expectedSubjectId: supplierId,
      expectedChallengeNonce: nonce1,
      now: new Date("2026-12-11T12:00:10.000Z"),
    });
    assert.deepEqual(okRes, { ok: true });

    // 2. Replay of same challenge nonce is blocked
    const replayRes = issuer.verifyPresentation({
      credential: cred1,
      expectedSubjectId: supplierId,
      expectedChallengeNonce: nonce1,
      now: new Date("2026-12-11T12:00:15.000Z"),
    });
    assert.equal(replayRes.ok, false);
    if (!replayRes.ok) assert.equal(replayRes.code, "CHALLENGE_REPLAYED");

    // 3. Expired credential is rejected
    const nonce2 = randomBytes(32).toString("hex");
    const cred2 = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonce2,
      attributeCommitment: commitment,
      ttlMs: 1_000,
      now,
    });
    const expiredRes = issuer.verifyPresentation({
      credential: cred2,
      expectedSubjectId: supplierId,
      expectedChallengeNonce: nonce2,
      now: new Date("2026-12-11T12:00:02.000Z"),
    });
    assert.equal(expiredRes.ok, false);
    if (!expiredRes.ok) assert.equal(expiredRes.code, "CREDENTIAL_EXPIRED");

    // 4. Revoked credential is rejected immediately
    const nonce3 = randomBytes(32).toString("hex");
    const cred3 = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonce3,
      attributeCommitment: commitment,
      ttlMs: 60_000,
      now,
    });
    issuer.revokeCredential(cred3.credential_id, "Supplier license suspended", now);
    assert.equal(issuer.isRevoked(cred3.credential_id), true);
    const revokedRes = issuer.verifyPresentation({
      credential: cred3,
      expectedSubjectId: supplierId,
      expectedChallengeNonce: nonce3,
      now: new Date("2026-12-11T12:00:05.000Z"),
    });
    assert.equal(revokedRes.ok, false);
    if (!revokedRes.ok) assert.equal(revokedRes.code, "CREDENTIAL_REVOKED");

    // 5. Tampered attribute commitment is rejected
    const nonce4 = randomBytes(32).toString("hex");
    const cred4 = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonce4,
      attributeCommitment: commitment,
      ttlMs: 60_000,
      now,
    });
    const tampered = { ...cred4, attribute_commitment: "f".repeat(64) };
    const tamperRes = issuer.verifyPresentation({
      credential: tampered,
      expectedSubjectId: supplierId,
      expectedChallengeNonce: nonce4,
      now: new Date("2026-12-11T12:00:05.000Z"),
    });
    assert.equal(tamperRes.ok, false);
    if (!tamperRes.ok) assert.equal(tamperRes.code, "INVALID_SIGNATURE");

    // 6. Wrong challenge nonce is rejected
    const wrongNonceRes = issuer.verifyPresentation({
      credential: cred4,
      expectedSubjectId: supplierId,
      expectedChallengeNonce: randomBytes(32).toString("hex"),
      now: new Date("2026-12-11T12:00:05.000Z"),
    });
    assert.equal(wrongNonceRes.ok, false);
    if (!wrongNonceRes.ok) assert.equal(wrongNonceRes.code, "CHALLENGE_NONCE_MISMATCH");
  });

  it("fail-closed adapter stays Level 2 when contract address is missing, and verifies Level 1 only when indexer confirms state", async () => {
    const issuer = freshIssuer();
    const supplierId = randomUUID();
    const { commitment } = commitPrivateAttributes({ grade: "verified" });
    const now = new Date("2026-12-11T12:00:00.000Z");

    // Missing contractAddress -> fails closed at Level 2
    const unconfigured = createFailClosedMidnightIssuerVerifier({ issuer });
    const nonceA = randomBytes(32).toString("hex");
    const credA = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonceA,
      attributeCommitment: commitment,
      now,
    });
    const rUnconf = await unconfigured.verify({
      supplierId,
      challengeNonce: nonceA,
      proof: { credential: credA, tx_hash: "a".repeat(64) },
      verificationTime: now,
    });
    assert.equal(rUnconf.valid, false);
    assert.equal(rUnconf.level, 2);

    // Configured with mocked Preview indexer returning bound supplier + nonce -> Level 1 verified
    const contractAddress = "0845581b9ea04ebc86594245ce5e4003c87527bda9cb169ecd62ce8a98ea3317";
    const nonceB = randomBytes(32).toString("hex");
    const credB = issuer.issueCredential({
      subjectId: supplierId,
      challengeNonce: nonceB,
      attributeCommitment: commitment,
      now,
    });
    const txHash = "b".repeat(64);
    const configured = createFailClosedMidnightIssuerVerifier({
      issuer,
      indexerUrl: "https://indexer.preview.midnight.network/api/v1/graphql",
      contractAddress,
      fetch: (async () =>
        new Response(
          JSON.stringify({
            data: {
              transactions: [
                {
                  hash: txHash,
                  contractActions: [
                    {
                      address: contractAddress,
                      state: { last_verified_supplier: supplierId, last_challenge_nonce: nonceB },
                    },
                  ],
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as typeof globalThis.fetch,
    });
    const rConf = await configured.verify({
      supplierId,
      challengeNonce: nonceB,
      proof: { credential: credB, tx_hash: txHash },
      verificationTime: now,
    });
    assert.equal(rConf.valid, true);
    assert.equal(rConf.level, 1);
    assert.equal(rConf.txHash, txHash);
  });
});

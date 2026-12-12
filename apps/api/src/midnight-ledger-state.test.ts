import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkEligibilityLedgerBinding, type EligibilityLedgerDecoder } from "./midnight-ledger-state.ts";
import { createMidnightPreviewVerifier } from "./supplier-verify.ts";

const SUPPLIER = "50000000-0000-4000-8000-00000000000a";
const OTHER_SUPPLIER = "50000000-0000-4000-8000-00000000000b";
const NONCE = "ab".repeat(32);
const OTHER_NONCE = "cd".repeat(32);
const UUID32 = SUPPLIER.replace(/-/g, "");
const PADDED = `${UUID32}${"00".repeat(16)}`;
const CONTRACT = "0845581b9ea04ebc86594245ce5e4003c87527bda9cb169ecd62ce8a98ea3317";
const TX = "905dd95eb8e401210d31133f2272cefea584843e64b4e031b2aa62180fb58607";

describe("Midnight ledger-state binding (exact structured decoding, no substring matching)", () => {
  it("accepts exact field equality for each documented supplier encoding (structured object)", () => {
    for (const supplierField of [SUPPLIER, SUPPLIER.toUpperCase(), UUID32, PADDED, `0x${PADDED}`, Buffer.from(SUPPLIER).toString("hex")]) {
      const r = checkEligibilityLedgerBinding(
        { last_verified_supplier: supplierField, last_challenge_nonce: NONCE.toUpperCase() },
        { supplierId: SUPPLIER, challengeNonce: NONCE },
      );
      assert.equal(r.ok, true, `supplier encoding ${supplierField.slice(0, 12)}…`);
      if (r.ok) assert.equal(r.decoding, "structured_object");
    }
  });

  it("rejects a different supplier, a different nonce, and swapped fields", () => {
    const wrongSupplier = checkEligibilityLedgerBinding(
      { last_verified_supplier: OTHER_SUPPLIER, last_challenge_nonce: NONCE },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(wrongSupplier.ok, false);
    if (!wrongSupplier.ok) assert.equal(wrongSupplier.code, "SUPPLIER_MISMATCH");

    const wrongNonce = checkEligibilityLedgerBinding(
      { last_verified_supplier: SUPPLIER, last_challenge_nonce: OTHER_NONCE },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(wrongNonce.ok, false);
    if (!wrongNonce.ok) assert.equal(wrongNonce.code, "NONCE_MISMATCH");

    const swapped = checkEligibilityLedgerBinding(
      { last_verified_supplier: NONCE, last_challenge_nonce: PADDED },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(swapped.ok, false);
  });

  it("rejects values that merely CONTAIN the expected supplier or nonce (old substring hole)", () => {
    const nonceEmbedded = checkEligibilityLedgerBinding(
      { last_verified_supplier: SUPPLIER, last_challenge_nonce: `${NONCE}ff` },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(nonceEmbedded.ok, false);
    if (!nonceEmbedded.ok) assert.equal(nonceEmbedded.code, "FIELD_INVALID");

    const supplierEmbedded = checkEligibilityLedgerBinding(
      { last_verified_supplier: `ff${PADDED}`, last_challenge_nonce: NONCE },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(supplierEmbedded.ok, false);
    if (!supplierEmbedded.ok) assert.equal(supplierEmbedded.code, "SUPPLIER_MISMATCH");

    const bothInOneField = checkEligibilityLedgerBinding(
      { last_verified_supplier: `${PADDED}${NONCE}`, last_challenge_nonce: OTHER_NONCE },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(bothInOneField.ok, false);
  });

  it("rejects missing fields, non-string fields, and invalid expected inputs", () => {
    const missing = checkEligibilityLedgerBinding({ last_verified_supplier: SUPPLIER }, { supplierId: SUPPLIER, challengeNonce: NONCE });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, "FIELD_MISSING");

    const nonString = checkEligibilityLedgerBinding(
      { last_verified_supplier: 7, last_challenge_nonce: NONCE },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
    );
    assert.equal(nonString.ok, false);

    const badExpected = checkEligibilityLedgerBinding(
      { last_verified_supplier: "x", last_challenge_nonce: NONCE },
      { supplierId: "not-a-uuid", challengeNonce: NONCE },
    );
    assert.equal(badExpected.ok, false);
    if (!badExpected.ok) assert.equal(badExpected.code, "EXPECTED_INPUT_INVALID");

    const nullState = checkEligibilityLedgerBinding(null, { supplierId: SUPPLIER, challengeNonce: NONCE });
    assert.equal(nullState.ok, false);
  });

  it("fails closed (VERIFICATION_INCOMPLETE) on opaque serialized hex when no decoder is configured", () => {
    const r = checkEligibilityLedgerBinding(`${PADDED}${NONCE}`, { supplierId: SUPPLIER, challengeNonce: NONCE });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.outcome, "VERIFICATION_INCOMPLETE");
      assert.equal(r.code, "STATE_OPAQUE_NO_DECODER");
    }
  });

  it("uses an injected compiled-contract decoder and still compares fields exactly", () => {
    const good: EligibilityLedgerDecoder = () => ({ last_verified_supplier: PADDED, last_challenge_nonce: NONCE });
    const ok = checkEligibilityLedgerBinding("aabbcc", { supplierId: SUPPLIER, challengeNonce: NONCE }, { decoder: good });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.decoding, "sdk_decoder");

    const wrong: EligibilityLedgerDecoder = () => ({ last_verified_supplier: PADDED, last_challenge_nonce: OTHER_NONCE });
    const bad = checkEligibilityLedgerBinding("aabbcc", { supplierId: SUPPLIER, challengeNonce: NONCE }, { decoder: wrong });
    assert.equal(bad.ok, false);

    const throws: EligibilityLedgerDecoder = () => {
      throw new Error("corrupt");
    };
    const failed = checkEligibilityLedgerBinding("aabbcc", { supplierId: SUPPLIER, challengeNonce: NONCE }, { decoder: throws });
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.equal(failed.code, "DECODER_FAILED");

    const notHex = checkEligibilityLedgerBinding("zz-not-hex", { supplierId: SUPPLIER, challengeNonce: NONCE }, { decoder: good });
    assert.equal(notHex.ok, false);
    if (!notHex.ok) assert.equal(notHex.code, "STATE_MALFORMED");
  });

  it("legacy substring scan only runs on explicit opt-in and is labelled as such", () => {
    const state = `6d69646e${UUID32}0000${NONCE}`;
    const optedIn = checkEligibilityLedgerBinding(state, { supplierId: SUPPLIER, challengeNonce: NONCE }, { allowLegacyOpaqueSubstringScan: true });
    assert.equal(optedIn.ok, true);
    if (optedIn.ok) assert.equal(optedIn.decoding, "legacy_opaque_substring");

    const missingNonce = checkEligibilityLedgerBinding(`6d69646e${UUID32}`, { supplierId: SUPPLIER, challengeNonce: NONCE }, { allowLegacyOpaqueSubstringScan: true });
    assert.equal(missingNonce.ok, false);

    const notOptedIn = checkEligibilityLedgerBinding(state, { supplierId: SUPPLIER, challengeNonce: NONCE });
    assert.equal(notOptedIn.ok, false);
  });
});

describe("pinned issuer reference fails closed (review of PR #285)", () => {
  const ISSUER = "11".repeat(32);

  it("a pinned allowlisted_issuer_ref with a decoded state that lacks the field is FIELD_MISSING, not a pass", () => {
    const r = checkEligibilityLedgerBinding(
      { last_verified_supplier: SUPPLIER, last_challenge_nonce: NONCE },
      { supplierId: SUPPLIER, challengeNonce: NONCE },
      { allowlistedIssuerRefHex: ISSUER },
    );
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.outcome, "PROOF_INVALID");
      assert.equal(r.code, "FIELD_MISSING");
    }
  });

  it("a pinned ref that matches passes, a different ref is ISSUER_REF_MISMATCH, and no pin keeps the old behaviour", () => {
    const base = { last_verified_supplier: SUPPLIER, last_challenge_nonce: NONCE };
    const exp = { supplierId: SUPPLIER, challengeNonce: NONCE };
    assert.equal(checkEligibilityLedgerBinding({ ...base, allowlisted_issuer_ref: ISSUER }, exp, { allowlistedIssuerRefHex: ISSUER }).ok, true);
    const wrong = checkEligibilityLedgerBinding({ ...base, allowlisted_issuer_ref: "22".repeat(32) }, exp, { allowlistedIssuerRefHex: ISSUER });
    assert.equal(wrong.ok, false);
    if (!wrong.ok) assert.equal(wrong.code, "ISSUER_REF_MISMATCH");
    assert.equal(checkEligibilityLedgerBinding(base, exp).ok, true);
  });
});

describe("createMidnightPreviewVerifier — outcomes and decoding mode", () => {
  const indexerResponse = (state: unknown) => async () =>
    new Response(JSON.stringify({ data: { transactions: [{ hash: TX, contractActions: [{ address: CONTRACT, state }] }] } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  const base = { indexerUrl: "https://indexer.preview.midnight.network/api/v4/graphql", contractAddress: CONTRACT };
  const input = { supplierId: SUPPLIER, challengeNonce: NONCE, proof: { tx_hash: TX }, verificationTime: new Date("2026-12-12T00:00:00Z") };

  it("PROOF_VERIFIED with structured object state", async () => {
    const v = createMidnightPreviewVerifier({ ...base, fetch: indexerResponse({ last_verified_supplier: PADDED, last_challenge_nonce: NONCE }) });
    const r = await v.verify(input);
    assert.equal(r.valid, true);
    assert.equal(r.outcome, "PROOF_VERIFIED");
    assert.equal(r.decoding, "structured_object");
  });

  it("VERIFICATION_INCOMPLETE (valid=false) on opaque hex without a decoder, even if it contains both values", async () => {
    const v = createMidnightPreviewVerifier({ ...base, fetch: indexerResponse(`${PADDED}${NONCE}`) });
    const r = await v.verify(input);
    assert.equal(r.valid, false);
    assert.equal(r.outcome, "VERIFICATION_INCOMPLETE");
  });

  it("legacy substring opt-in never yields Level 1 and is labelled degraded", async () => {
    const v = createMidnightPreviewVerifier({
      ...base,
      allowLegacyOpaqueSubstringScan: true,
      fetch: indexerResponse(`${PADDED}${NONCE}`),
    });
    const r = await v.verify(input);
    assert.equal(r.decoding, "legacy_opaque_substring");
    assert.equal(r.level, 2, "a substring match must not earn the Level 1 label");
    assert.notEqual(r.outcome, "PROOF_VERIFIED");
    assert.equal(r.txHash, undefined, "no Level 1 evidence hash is recorded for a degraded match");
  });

  it("PROOF_VERIFIED via injected decoder reports sdk_decoder", async () => {
    const v = createMidnightPreviewVerifier({
      ...base,
      fetch: indexerResponse("aabbcc"),
      ledgerDecoder: () => ({ last_verified_supplier: PADDED, last_challenge_nonce: NONCE }),
    });
    const r = await v.verify(input);
    assert.equal(r.valid, true);
    assert.equal(r.decoding, "sdk_decoder");
  });

  it("maps issuer, expiry, indexer failure and malformed tx to distinct outcomes", async () => {
    const v = createMidnightPreviewVerifier({ ...base, fetch: indexerResponse({ last_verified_supplier: PADDED, last_challenge_nonce: NONCE }) });
    assert.equal((await v.verify({ ...input, proof: { tx_hash: TX, issuer_ref: "Evil Issuer" } })).outcome, "ISSUER_UNTRUSTED");
    assert.equal((await v.verify({ ...input, proof: { tx_hash: TX, expiry_date: "2020-01-01T00:00:00Z" } })).outcome, "CREDENTIAL_EXPIRED");
    assert.equal((await v.verify({ ...input, proof: { verified: true } })).outcome, "PROOF_INVALID");

    const down = createMidnightPreviewVerifier({
      ...base,
      fetch: async () => new Response("nope", { status: 503 }),
    });
    assert.equal((await down.verify(input)).outcome, "VERIFICATION_INCOMPLETE");
  });
});

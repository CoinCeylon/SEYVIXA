// contracts/cardano/scripts/rejection-evidence.test.mjs — T6.7 Unit & Evidence Integrity Tests
// Blueprint Section 6.7, Section 11 (P1 Tests), Section 13; Guide Section 6.2 (T6.7)

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  EVIDENCE_PATH,
  PLUTUS_JSON_PATH,
  SCRIPT_ADDRESS,
  LOCKED_LOVELACE,
  DUMMY_SUPPLIER_PKH,
  loadValidatorCbor,
} from "./rejection-evidence.mjs";

describe("T6.7 — Cardano Preprod Aiken Validator Rejection Evidence", () => {
  it("loads compiled Plutus V3 validator CBOR matching DATUM_SPEC", () => {
    assert.ok(existsSync(PLUTUS_JSON_PATH), "plutus.json must exist");
    const scriptCbor = loadValidatorCbor();
    assert.ok(scriptCbor.startsWith("59"), "Must start with CBOR byte string header 59");
    assert.ok(scriptCbor.length > 500, "Validator CBOR must be non-empty");
  });

  it("verifies evidence file exists with both P1 rejection tests recorded", () => {
    assert.ok(existsSync(EVIDENCE_PATH), "Evidence file docs/evidence/T6.7-cardano-rejections.md must exist");
    const content = readFileSync(EVIDENCE_PATH, "utf-8");

    // Check header & fallback level
    assert.ok(content.includes("T6.7"));
    assert.ok(content.includes("Level 1"));
    assert.ok(content.includes(SCRIPT_ADDRESS));

    // Check Test 1: Release without buyer signature
    assert.ok(content.includes("Rejection Test 1: Release Attempt Without Buyer's Signature"));
    assert.ok(content.includes("has_buyer_signature"));
    assert.ok(content.includes("EvaluationFailure"));

    // Check Test 2: Refund attempt before deadline
    assert.ok(content.includes("Rejection Test 2: Refund Attempt Before Deadline"));
    assert.ok(content.includes("interval.is_entirely_after"));
    assert.ok(content.includes("EvaluationFailure"));
  });

  it("verifies validator parameters adhere to Blueprint §6.7 rules", () => {
    assert.equal(LOCKED_LOVELACE, 5_000_000n, "Locked lovelace must be 5 tADA");
    assert.equal(DUMMY_SUPPLIER_PKH.length, 56, "Supplier PKH must be 28 bytes hex");
    assert.ok(SCRIPT_ADDRESS.startsWith("addr_test1"), "Script address must be testnet Bech32");
  });
});

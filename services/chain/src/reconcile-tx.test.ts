// Deterministic unit tests for T7.7 (`reconcileChainTx`).
// Covers: confirmed, found (pending_on_chain), not_found with window open (safe identical resubmit,
// refuses mismatched second tx), not_found after window (failed), contract_validation_failed (failed),
// and chain-data API down (unverifiable, never failed).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cst, pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { reconcileChainTx } from "./reconcile-tx.ts";

const VALID_UNTIL_ISO = "2026-12-03T12:05:00.000Z";
const VALID_UNTIL_MS = Date.parse(VALID_UNTIL_ISO);
const NOW_OPEN_MS = VALID_UNTIL_MS - 60_000;
const NOW_EXPIRED_MS = VALID_UNTIL_MS + 1_000;

function makeMinimalCborTx(coin: bigint): { cborHex: string; txHash: string } {
  const addr = serializeAddressObj(pubKeyAddress("11".repeat(28)), 0);
  const input = new cst.TransactionInput(cst.TransactionId("a".repeat(64)), 0n);
  const output = new cst.TransactionOutput(cst.Address.fromBech32(addr), new cst.Value(coin));
  const body = new cst.TransactionBody(
    cst.CborSet.fromCore([input.toCore()], cst.TransactionInput.fromCore),
    [output],
    200_000n,
  );
  const tx = new cst.Transaction(body, new cst.TransactionWitnessSet());
  return { cborHex: String(tx.toCbor()), txHash: String(tx.getId()).toLowerCase() };
}

describe("T7.7 — reconcileChainTx (P0-6 chain reconciliation)", () => {
  it("returns confirmed when stored txHash is confirmed on-chain and never submits", async () => {
    const { txHash, cborHex } = makeMinimalCborTx(5_000_000n);
    let submitCount = 0;

    const res = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO, signedTx: cborHex },
      {
        readTxStatus: async () => ({ status: "confirmed", confirmations: 4, blockHeight: 12345 }),
        submitter: {
          async submitTx() {
            submitCount++;
            return txHash;
          },
        },
        nowMs: () => NOW_OPEN_MS,
      },
    );

    assert.deepEqual(res, { status: "confirmed", txHash, confirmations: 4, blockHeight: 12345 });
    assert.equal(submitCount, 0);
  });

  it("returns pending_on_chain when found below confirmation depth and never submits", async () => {
    const { txHash, cborHex } = makeMinimalCborTx(5_000_000n);
    let submitCount = 0;

    const res = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO, signedTx: cborHex },
      {
        readTxStatus: async () => ({ status: "found", confirmations: 1, blockHeight: 12345 }),
        submitter: {
          async submitTx() {
            submitCount++;
            return txHash;
          },
        },
        nowMs: () => NOW_OPEN_MS,
      },
    );

    assert.deepEqual(res, { status: "pending_on_chain", txHash, confirmations: 1, blockHeight: 12345 });
    assert.equal(submitCount, 0);
  });

  it("returns resubmit_safe when not_found and window is open, resubmitting only the exact identical signedTx", async () => {
    const { txHash, cborHex } = makeMinimalCborTx(5_000_000n);
    const submitted: string[] = [];

    // Without submitter: reports resubmit_safe without side effects
    const dryRes = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO },
      {
        readTxStatus: async () => ({ status: "not_found" }),
        nowMs: () => NOW_OPEN_MS,
      },
    );
    assert.deepEqual(dryRes, { status: "resubmit_safe", txHash, resubmitted: false });

    // With submitter + identical signedTx: resubmits exact same tx once
    const liveRes = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO, signedTx: cborHex },
      {
        readTxStatus: async () => ({ status: "not_found" }),
        submitter: {
          async submitTx(hex: string) {
            submitted.push(hex);
            return txHash;
          },
        },
        nowMs: () => NOW_OPEN_MS,
      },
    );
    assert.deepEqual(liveRes, { status: "resubmit_safe", txHash, resubmitted: true });
    assert.deepEqual(submitted, [cborHex]);

    // Refuses a different/rebuilt signedTx (different hash) — proves no duplicate tx can be submitted
    const otherTx = makeMinimalCborTx(5_000_001n);
    let secondSubmitCount = 0;
    const mismatchRes = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO, signedTx: otherTx.cborHex },
      {
        readTxStatus: async () => ({ status: "not_found" }),
        submitter: {
          async submitTx() {
            secondSubmitCount++;
            return otherTx.txHash;
          },
        },
        nowMs: () => NOW_OPEN_MS,
      },
    );
    assert.deepEqual(mismatchRes, {
      status: "unverifiable",
      txHash,
      reason: "resubmit_tx_hash_mismatch",
    });
    assert.equal(secondSubmitCount, 0);
  });

  it("returns failed when not_found at or after validity window expiry and never submits", async () => {
    const { txHash, cborHex } = makeMinimalCborTx(5_000_000n);
    let submitCount = 0;

    for (const ts of [VALID_UNTIL_MS, NOW_EXPIRED_MS]) {
      const res = await reconcileChainTx(
        { txHash, validUntilIso: VALID_UNTIL_ISO, signedTx: cborHex },
        {
          readTxStatus: async () => ({ status: "not_found" }),
          submitter: {
            async submitTx() {
              submitCount++;
              return txHash;
            },
          },
          nowMs: () => ts,
        },
      );
      assert.deepEqual(res, { status: "failed", txHash, reason: "validity_window_expired" });
    }
    assert.equal(submitCount, 0);
  });

  it("returns unverifiable (never failed) when chain-data API is down or throws", async () => {
    const { txHash } = makeMinimalCborTx(5_000_000n);

    const apiDownRes = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO },
      {
        readTxStatus: async () => ({ status: "error", reason: "api_unreachable" }),
        nowMs: () => NOW_EXPIRED_MS,
      },
    );
    assert.deepEqual(apiDownRes, { status: "unverifiable", txHash, reason: "api_unreachable" });

    const thrownRes = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO },
      {
        readTxStatus: async () => {
          throw new Error("socket hang up");
        },
        nowMs: () => NOW_EXPIRED_MS,
      },
    );
    assert.deepEqual(thrownRes, { status: "unverifiable", txHash, reason: "api_unreachable" });
  });

  it("returns failed when on-chain script validation failed (contract_validation_failed)", async () => {
    const { txHash } = makeMinimalCborTx(5_000_000n);

    const res = await reconcileChainTx(
      { txHash, validUntilIso: VALID_UNTIL_ISO },
      {
        readTxStatus: async () => ({ status: "error", reason: "contract_validation_failed" }),
        nowMs: () => NOW_OPEN_MS,
      },
    );
    assert.deepEqual(res, { status: "failed", txHash, reason: "contract_validation_failed" });
  });
});

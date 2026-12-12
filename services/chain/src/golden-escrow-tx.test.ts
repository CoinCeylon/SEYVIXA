// Golden-output test for the REAL MeshTxBuilder (no mock builder): builds escrow lock, release and refund
// transactions offline from fixed inputs and compares the unsigned CBOR with a committed golden file.
// Purpose: detect any change in transaction serialization when dependencies are updated or overridden (PR #291).
// Offline: fake UTxOs, stub script evaluator, fixed clock. Never signs or submits. Regenerate only on purpose:
//   GOLDEN_WRITE=1 node --test src/golden-escrow-tx.test.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import type { UTxO } from "@meshsdk/core";
import { resolvePaymentKeyHash } from "@meshsdk/core";
import { encodeEscrowInlineDatumCbor } from "../../../tools/verifier/src/chain-reader.ts";
import { buildLockTx, computeActionCommitment, type StoredLockActionRecord, type StoredOwnerRecord } from "./lock-tx.ts";
import {
  buildRefundTx,
  buildReleaseTx,
  type StoredLockChainRecord,
  type StoredSettlementActionRecord,
} from "./settlement-tx.ts";

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), "..", "test-fixtures", "golden-escrow-tx.json");
const BUYER = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae";
const BUYER_HASH = "9493315cd92eb5d8c4304e67b7e16ae36d61d34502694657811a2c8e";
const SUPPLIER = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const SCRIPT = "addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0";
const SALT = "bb".repeat(32);
const LOCK_TX = "cc".repeat(32);
const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const PROC_ID = "00000000-0000-4000-8000-000000000010";
const DEADLINE = "2026-12-03T12:00:00.000Z";

const payload = {
  procurement_id: PROC_ID,
  owner_id: OWNER_ID,
  supplier_id: "00000000-0000-4000-8000-000000000002",
  payee_address: SUPPLIER,
  items: [{ description: "Linen sets", quantity: 10 }],
  total_lkr: "45000.00",
  settlement_asset: "tADA",
  escrow_amount_tada: "5.000000",
  escrow_script_address: SCRIPT,
  refund_deadline: DEADLINE,
  expiry: "2026-12-10T12:00:00.000Z",
  nonce: "golden-nonce-001",
};
const canonical = JSON.stringify(payload);
const hash = createHash("sha256").update(canonical, "utf8").digest("hex");
const owner: StoredOwnerRecord = { id: OWNER_ID, owner_address: BUYER, payment_key_hash: BUYER_HASH };

const buyerUtxos: UTxO[] = [
  { input: { txHash: "aa".repeat(32), outputIndex: 0 }, output: { address: BUYER, amount: [{ unit: "lovelace", quantity: "25000000" }] } },
  { input: { txHash: "dd".repeat(32), outputIndex: 1 }, output: { address: BUYER, amount: [{ unit: "lovelace", quantity: "10000000" }] } },
];
const inlineDatum = encodeEscrowInlineDatumCbor({
  buyer: BUYER_HASH,
  supplier: resolvePaymentKeyHash(SUPPLIER),
  lockedAmountLovelace: 5_000_000n,
  refundDeadlineMs: BigInt(Date.parse(DEADLINE)),
  actionCommitment: computeActionCommitment(hash, SALT),
});
const scriptUtxos: UTxO[] = [
  {
    input: { txHash: LOCK_TX, outputIndex: 0 },
    output: { address: SCRIPT, amount: [{ unit: "lovelace", quantity: "5000000" }], plutusData: inlineDatum },
  },
];
// Fixed execution budget so no script evaluation (and no network) is needed.
const evaluator = {
  evaluateTx: async () => [{ tag: "SPEND" as const, index: 0, budget: { mem: 500_000, steps: 200_000_000 } }],
};

// Offline stand-in for the chain indexer: serves only the fixed UTxOs above.
const fetcher = {
  fetchUTxOs: async (txHash: string, index?: number) =>
    [...scriptUtxos, ...buyerUtxos].filter((u) => u.input.txHash === txHash && (index === undefined || u.input.outputIndex === index)),
  fetchAddressUTxOs: async (address: string) => (address === SCRIPT ? scriptUtxos : buyerUtxos),
} as never;

async function buildAll() {
  // Mesh coin selection uses Math.random when several wallet UTxOs qualify; pin it so the golden output is stable.
  const realRandom = Math.random;
  Math.random = () => 0.25;
  try {
    return await buildAllInner();
  } finally {
    Math.random = realRandom;
  }
}

async function buildAllInner() {
  const lockAction: StoredLockActionRecord = {
    id: "00000000-0000-4000-8000-000000000099",
    owner_id: OWNER_ID,
    action_type: "ESCROW_LOCK",
    status: "APPROVED",
    canonical_payload: canonical,
    action_hash: hash,
    commitment_salt: SALT,
  };
  const lock = await buildLockTx(lockAction.id, {
    scriptAddress: SCRIPT,
    db: { getActionById: async () => lockAction, getOwnerById: async () => owner },
    getBuyerUtxos: async () => buyerUtxos,
    nowMs: () => Date.parse("2026-11-26T12:00:00.000Z"),
  });

  const settlement = (type: "ESCROW_RELEASE" | "ESCROW_REFUND"): StoredSettlementActionRecord => ({
    id: type === "ESCROW_RELEASE" ? "00000000-0000-4000-8000-0000000000a1" : "00000000-0000-4000-8000-0000000000a2",
    procurement_id: PROC_ID,
    owner_id: OWNER_ID,
    action_type: type,
    status: "APPROVED",
    canonical_payload: canonical,
    action_hash: hash,
  });
  const lockRecord: StoredLockChainRecord = { tx_hash: LOCK_TX, escrow_utxo_ref: `${LOCK_TX}#0`, status: "confirmed", settled: false };
  const settleDeps = (action: StoredSettlementActionRecord, nowMs: number) => ({
    db: {
      getActionById: async () => action,
      getOwnerById: async () => owner,
      getLockTransactionByProcurementId: async () => lockRecord,
    },
    getScriptUtxos: async () => scriptUtxos,
    getBuyerUtxos: async () => buyerUtxos,
    evaluator,
    fetcher,
    nowMs: () => nowMs,
  });
  const rel = settlement("ESCROW_RELEASE");
  const ref = settlement("ESCROW_REFUND");
  const release = await buildReleaseTx(rel.id, settleDeps(rel, Date.parse("2026-12-02T12:00:00.000Z")));
  const refund = await buildRefundTx(ref.id, settleDeps(ref, Date.parse("2026-12-03T12:05:00.000Z")));
  return {
    lock: lock.unsignedTxCborHex,
    release: release.unsignedTxCborHex,
    refund: refund.unsignedTxCborHex,
  };
}

describe("golden escrow transactions (real MeshTxBuilder, offline)", () => {
  it("lock, release and refund unsigned CBOR equal the committed golden output", async () => {
    const built = await buildAll();
    for (const [name, cbor] of Object.entries(built)) assert.match(cbor, /^[0-9a-f]+$/, `${name} is hex`);
    if (process.env.GOLDEN_WRITE === "1") {
      writeFileSync(GOLDEN, JSON.stringify(built, null, 2) + "\n");
      return;
    }
    assert.ok(existsSync(GOLDEN), "golden file missing; generate it on a known-good build with GOLDEN_WRITE=1");
    const golden = JSON.parse(readFileSync(GOLDEN, "utf8")) as Record<string, string>;
    assert.equal(built.lock, golden.lock, "lock tx CBOR changed");
    assert.equal(built.release, golden.release, "release tx CBOR changed");
    assert.equal(built.refund, golden.refund, "refund tx CBOR changed");
  });
});

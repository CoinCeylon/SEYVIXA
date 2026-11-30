// T7.4 — Deterministic unit tests for `buildReleaseTx` and `buildRefundTx`
// (Blueprint Sections 6.5, 6.7; Guide Section 4.3 & Section 6 T7.4; DATUM_SPEC.md).
// Uses fake Preprod addresses, fake UTxOs, injected DB reader, and recording MeshTxBuilder.
// Never signs, never submits, and never reads `.env` secrets.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { SLOT_CONFIG_NETWORK, mConStr0, mConStr1, slotToBeginUnixTime, type UTxO } from "@meshsdk/core";
import type { StoredOwnerRecord } from "./lock-tx.ts";
import {
  SettlementTxError,
  buildRefundTx,
  buildReleaseTx,
  computeRefundValidityWindow,
  loadEscrowValidatorCbor,
  type SettlementTxBuilderLike,
  type SettlementTxDataReader,
  type StoredLockChainRecord,
  type StoredSettlementActionRecord,
} from "./settlement-tx.ts";

// Official CIP-19 testnet vectors (fake demo values).
const FAKE_BUYER_ADDRESS =
  "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgs68faae";
const FAKE_BUYER_KEY_HASH = "9493315cd92eb5d8c4304e67b7e16ae36d61d34502694657811a2c8e";
const FAKE_SUPPLIER_ADDRESS =
  "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const FAKE_SUPPLIER_KEY_HASH = "11111111111111111111111111111111111111111111111111111111";
const FAKE_SCRIPT_ADDRESS =
  "addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0";
const FAKE_MAINNET_ADDRESS =
  "addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x";
const FAKE_LOCK_TX_HASH = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const FAKE_ESCROW_UTXO_REF = `${FAKE_LOCK_TX_HASH}#0`;
const FAKE_COLLATERAL_TX_HASH = "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const FAKE_UNSIGNED_TX_CBOR = "84a40081825820deadbeef00018182581d60949331";

const REFUND_DEADLINE_ISO = "2026-12-03T12:00:00.000Z";
const REFUND_DEADLINE_MS = Date.parse(REFUND_DEADLINE_ISO);
const NOW_BEFORE_DEADLINE_MS = Date.parse("2026-12-02T12:00:00.000Z");
const NOW_AFTER_DEADLINE_MS = Date.parse("2026-12-03T12:05:00.000Z");

const FAKE_SCRIPT_UTXOS: UTxO[] = [
  {
    input: { txHash: FAKE_LOCK_TX_HASH, outputIndex: 0 },
    output: {
      address: FAKE_SCRIPT_ADDRESS,
      amount: [{ unit: "lovelace", quantity: "5000000" }],
    },
  },
];

const FAKE_BUYER_UTXOS: UTxO[] = [
  {
    input: { txHash: FAKE_COLLATERAL_TX_HASH, outputIndex: 1 },
    output: {
      address: FAKE_BUYER_ADDRESS,
      amount: [{ unit: "lovelace", quantity: "10000000" }],
    },
  },
];

function makeStoredAction(
  actionType: "ESCROW_RELEASE" | "ESCROW_REFUND",
  overrides: {
    action?: Partial<StoredSettlementActionRecord>;
    payload?: Record<string, unknown>;
  } = {},
): StoredSettlementActionRecord {
  const payloadObj = {
    procurement_id: "00000000-0000-4000-8000-000000000010",
    owner_id: "00000000-0000-4000-8000-000000000001",
    supplier_id: "00000000-0000-4000-8000-000000000002",
    payee_address: FAKE_SUPPLIER_ADDRESS,
    items: [{ description: "Linen sets", quantity: 10 }],
    total_lkr: "45000.00",
    settlement_asset: "tADA",
    escrow_amount_tada: "5.000000",
    escrow_script_address: FAKE_SCRIPT_ADDRESS,
    refund_deadline: REFUND_DEADLINE_ISO,
    expiry: "2026-12-10T12:00:00.000Z",
    nonce: "nonce-settle-001",
    ...overrides.payload,
  };
  const canonicalPayload = JSON.stringify(payloadObj);
  const actionHash = createHash("sha256").update(canonicalPayload, "utf8").digest("hex");

  return {
    id: "00000000-0000-4000-8000-000000000088",
    procurement_id: "00000000-0000-4000-8000-000000000010",
    owner_id: "00000000-0000-4000-8000-000000000001",
    action_type: actionType,
    status: "APPROVED",
    canonical_payload: canonicalPayload,
    action_hash: actionHash,
    ...overrides.action,
  };
}

function makeOwner(overrides: Partial<StoredOwnerRecord> = {}): StoredOwnerRecord {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    owner_address: FAKE_BUYER_ADDRESS,
    payment_key_hash: FAKE_BUYER_KEY_HASH,
    ...overrides,
  };
}

function makeLockRecord(overrides: Partial<StoredLockChainRecord> = {}): StoredLockChainRecord {
  return {
    tx_hash: FAKE_LOCK_TX_HASH,
    escrow_utxo_ref: FAKE_ESCROW_UTXO_REF,
    status: "confirmed",
    settled: false,
    ...overrides,
  };
}

function createMockDb(
  action: StoredSettlementActionRecord | null,
  owner: StoredOwnerRecord | null = makeOwner(),
  lockRecord: StoredLockChainRecord | null = makeLockRecord(),
): SettlementTxDataReader {
  return {
    getActionById: async (id) => (action && action.id === id ? action : null),
    getOwnerById: async (id) => (owner && owner.id === id ? owner : null),
    getLockTransactionByProcurementId: async (pid) =>
      lockRecord && action && action.procurement_id === pid ? lockRecord : null,
  };
}

interface RecordedSettlementCalls {
  plutusV3Calls: number;
  txIns: Array<{ txHash: string; txIndex: number }>;
  scripts: string[];
  inlineDatumPresentCalls: number;
  redeemers: Array<{ redeemer: unknown; type: string | undefined }>;
  requiredSigners: string[];
  collaterals: Array<{ txHash: string; txIndex: number }>;
  txOuts: Array<{ address: string; amount: Array<{ unit: string; quantity: string }> }>;
  changeAddresses: string[];
  invalidBeforeSlots: number[];
  invalidAfterSlots: number[];
  completeCalls: number;
}

function createRecordingBuilder(resultHex: string = FAKE_UNSIGNED_TX_CBOR): {
  builder: SettlementTxBuilderLike;
  calls: RecordedSettlementCalls;
} {
  const calls: RecordedSettlementCalls = {
    plutusV3Calls: 0,
    txIns: [],
    scripts: [],
    inlineDatumPresentCalls: 0,
    redeemers: [],
    requiredSigners: [],
    collaterals: [],
    txOuts: [],
    changeAddresses: [],
    invalidBeforeSlots: [],
    invalidAfterSlots: [],
    completeCalls: 0,
  };

  const builder: SettlementTxBuilderLike = {
    spendingPlutusScriptV3() {
      calls.plutusV3Calls += 1;
      return this;
    },
    txIn(txHash, txIndex) {
      calls.txIns.push({ txHash, txIndex });
      return this;
    },
    txInScript(scriptCbor) {
      calls.scripts.push(scriptCbor);
      return this;
    },
    txInInlineDatumPresent() {
      calls.inlineDatumPresentCalls += 1;
      return this;
    },
    txInRedeemerValue(redeemer, type) {
      calls.redeemers.push({ redeemer, type });
      return this;
    },
    requiredSignerHash(pubKeyHash) {
      calls.requiredSigners.push(pubKeyHash);
      return this;
    },
    txInCollateral(txHash, txIndex) {
      calls.collaterals.push({ txHash, txIndex });
      return this;
    },
    txOut(address, amount) {
      calls.txOuts.push({ address, amount });
      return this;
    },
    changeAddress(address) {
      calls.changeAddresses.push(address);
      return this;
    },
    selectUtxosFrom() {
      return this;
    },
    invalidBefore(slot) {
      calls.invalidBeforeSlots.push(slot);
      return this;
    },
    invalidHereafter(slot) {
      calls.invalidAfterSlots.push(slot);
      return this;
    },
    async complete() {
      calls.completeCalls += 1;
      return resultHex;
    },
  };

  return { builder, calls };
}

function mockResolveKeyHash(address: string): string {
  if (address === FAKE_BUYER_ADDRESS) return FAKE_BUYER_KEY_HASH;
  if (address === FAKE_SUPPLIER_ADDRESS) return FAKE_SUPPLIER_KEY_HASH;
  throw new Error(`Unexpected address: ${address}`);
}

describe("T7.4 — Validator loader & refund deadline validity window", () => {
  it("loads compiled Plutus V3 validator CBOR from contracts/cardano/plutus.json", () => {
    const cbor = loadEscrowValidatorCbor();
    assert.match(cbor, /^[0-9a-f]+$/);
    assert.ok(cbor.length > 100);
  });

  it("refuses refund validity window at exact deadline or one slot earlier, and accepts strictly after", () => {
    const deadlineBig = BigInt(REFUND_DEADLINE_MS);
    assert.throws(
      () => computeRefundValidityWindow(REFUND_DEADLINE_MS, deadlineBig),
      (err: unknown) => err instanceof SettlementTxError && err.code === "DEADLINE_NOT_PASSED",
    );
    assert.throws(
      () => computeRefundValidityWindow(REFUND_DEADLINE_MS - 1000, deadlineBig),
      (err: unknown) => err instanceof SettlementTxError && err.code === "DEADLINE_NOT_PASSED",
    );

    const win = computeRefundValidityWindow(REFUND_DEADLINE_MS + 1000, deadlineBig, 300);
    assert.ok(
      BigInt(slotToBeginUnixTime(win.invalidBeforeSlot, SLOT_CONFIG_NETWORK.preprod)) > deadlineBig,
    );
    assert.equal(win.invalidAfterSlot - win.invalidBeforeSlot, 300);
  });
});

describe("T7.4 — buildReleaseTx(actionId, deps)", () => {
  it("builds unsigned Plutus V3 release tx with Release redeemer, buyer signer, separate collateral, and supplier payout", async () => {
    const action = makeStoredAction("ESCROW_RELEASE");
    const { builder, calls } = createRecordingBuilder();

    const result = await buildReleaseTx(action.id, {
      db: createMockDb(action),
      getScriptUtxos: async () => FAKE_SCRIPT_UTXOS,
      getBuyerUtxos: async () => FAKE_BUYER_UTXOS,
      createTxBuilder: () => builder,
      resolveKeyHash: mockResolveKeyHash,
      nowMs: () => NOW_BEFORE_DEADLINE_MS,
      ttlSeconds: 300,
    });

    assert.equal(result.unsignedTxCborHex, FAKE_UNSIGNED_TX_CBOR);
    assert.equal(result.kind, "release");
    assert.equal(result.escrowUtxoRef, FAKE_ESCROW_UTXO_REF);
    assert.equal(result.collateralUtxoRef, `${FAKE_COLLATERAL_TX_HASH}#1`);
    assert.equal(result.recipientAddress, FAKE_SUPPLIER_ADDRESS);
    assert.equal(result.recipientKeyHash, FAKE_SUPPLIER_KEY_HASH);
    assert.equal(result.lockedAmountLovelace, 5_000_000n);
    assert.deepEqual(result.requiredSigners, [FAKE_BUYER_KEY_HASH]);
    assert.deepEqual(result.redeemer, mConStr0([]));

    assert.equal(calls.plutusV3Calls, 1);
    assert.deepEqual(calls.txIns, [{ txHash: FAKE_LOCK_TX_HASH, txIndex: 0 }]);
    assert.equal(calls.inlineDatumPresentCalls, 1);
    assert.deepEqual(calls.redeemers, [{ redeemer: mConStr0([]), type: "Mesh" }]);
    assert.deepEqual(calls.requiredSigners, [FAKE_BUYER_KEY_HASH]);
    assert.deepEqual(calls.collaterals, [{ txHash: FAKE_COLLATERAL_TX_HASH, txIndex: 1 }]);
    assert.deepEqual(calls.txOuts, [
      { address: FAKE_SUPPLIER_ADDRESS, amount: [{ unit: "lovelace", quantity: "5000000" }] },
    ]);
    assert.equal(calls.invalidAfterSlots[0] - calls.invalidBeforeSlots[0], 300);
    assert.equal(calls.completeCalls, 1);
  });

  it("refuses wrong action_type, already settled action, missing lock UTxO, missing owner key hash, or missing collateral", async () => {
    const releaseAction = makeStoredAction("ESCROW_RELEASE");
    const baseDeps = {
      getScriptUtxos: async () => FAKE_SCRIPT_UTXOS,
      getBuyerUtxos: async () => FAKE_BUYER_UTXOS,
      createTxBuilder: () => createRecordingBuilder().builder,
      resolveKeyHash: mockResolveKeyHash,
      nowMs: () => NOW_BEFORE_DEADLINE_MS,
    };

    const refundAction = makeStoredAction("ESCROW_REFUND");
    await assert.rejects(
      () => buildReleaseTx(refundAction.id, { ...baseDeps, db: createMockDb(refundAction) }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "INVALID_ACTION_TYPE",
    );

    const settledAction = makeStoredAction("ESCROW_RELEASE", { action: { status: "SUCCEEDED" } });
    await assert.rejects(
      () => buildReleaseTx(settledAction.id, { ...baseDeps, db: createMockDb(settledAction) }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "ACTION_ALREADY_SETTLED",
    );

    await assert.rejects(
      () =>
        buildReleaseTx(releaseAction.id, {
          ...baseDeps,
          db: createMockDb(releaseAction, makeOwner(), makeLockRecord({ settled: true })),
        }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "ACTION_ALREADY_SETTLED",
    );

    await assert.rejects(
      () =>
        buildReleaseTx(releaseAction.id, {
          ...baseDeps,
          db: createMockDb(releaseAction, makeOwner(), null),
        }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "LOCK_TX_MISSING",
    );

    await assert.rejects(
      () =>
        buildReleaseTx(releaseAction.id, {
          ...baseDeps,
          db: createMockDb(releaseAction, makeOwner({ payment_key_hash: null })),
        }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "OWNER_KEY_UNREGISTERED",
    );

    await assert.rejects(
      () =>
        buildReleaseTx(releaseAction.id, {
          ...baseDeps,
          db: createMockDb(releaseAction),
          getBuyerUtxos: async () => [
            {
              input: { txHash: FAKE_COLLATERAL_TX_HASH, outputIndex: 0 },
              output: { address: FAKE_BUYER_ADDRESS, amount: [{ unit: "lovelace", quantity: "2000000" }] },
            },
          ],
        }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "COLLATERAL_MISSING",
    );

    const mainnetAction = makeStoredAction("ESCROW_RELEASE", {
      payload: { payee_address: FAKE_MAINNET_ADDRESS },
    });
    await assert.rejects(
      () => buildReleaseTx(mainnetAction.id, { ...baseDeps, db: createMockDb(mainnetAction) }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "NETWORK_NOT_TESTNET",
    );

    // Escrow UTxO holds fewer lovelace than stored escrow_amount_tada (fail-closed)
    const underfundedEscrowUtxos: UTxO[] = [
      {
        ...FAKE_SCRIPT_UTXOS[0],
        output: {
          ...FAKE_SCRIPT_UTXOS[0].output,
          amount: [{ unit: "lovelace", quantity: "4999999" }],
        },
      },
    ];
    await assert.rejects(
      () =>
        buildReleaseTx(releaseAction.id, {
          ...baseDeps,
          db: createMockDb(releaseAction),
          getScriptUtxos: async () => underfundedEscrowUtxos,
        }),
      (err: unknown) => err instanceof SettlementTxError && err.code === "ESCROW_UTXO_INSUFFICIENT",
    );
  });
});

describe("T7.4 — buildRefundTx(actionId, deps)", () => {
  it("builds unsigned Plutus V3 refund tx after deadline with Refund redeemer, buyer signer, and buyer payout", async () => {
    const action = makeStoredAction("ESCROW_REFUND");
    const { builder, calls } = createRecordingBuilder();

    const result = await buildRefundTx(action.id, {
      db: createMockDb(action),
      getScriptUtxos: async () => FAKE_SCRIPT_UTXOS,
      getBuyerUtxos: async () => FAKE_BUYER_UTXOS,
      createTxBuilder: () => builder,
      resolveKeyHash: mockResolveKeyHash,
      nowMs: () => NOW_AFTER_DEADLINE_MS,
      ttlSeconds: 300,
    });

    assert.equal(result.unsignedTxCborHex, FAKE_UNSIGNED_TX_CBOR);
    assert.equal(result.kind, "refund");
    assert.equal(result.recipientAddress, FAKE_BUYER_ADDRESS);
    assert.equal(result.recipientKeyHash, FAKE_BUYER_KEY_HASH);
    assert.equal(result.lockedAmountLovelace, 5_000_000n);
    assert.deepEqual(result.requiredSigners, [FAKE_BUYER_KEY_HASH]);
    assert.deepEqual(result.redeemer, mConStr1([]));

    assert.deepEqual(calls.redeemers, [{ redeemer: mConStr1([]), type: "Mesh" }]);
    assert.deepEqual(calls.requiredSigners, [FAKE_BUYER_KEY_HASH]);
    assert.deepEqual(calls.txOuts, [
      { address: FAKE_BUYER_ADDRESS, amount: [{ unit: "lovelace", quantity: "5000000" }] },
    ]);
    assert.ok(
      BigInt(slotToBeginUnixTime(calls.invalidBeforeSlots[0], SLOT_CONFIG_NETWORK.preprod)) >
        BigInt(REFUND_DEADLINE_MS),
    );
  });

  it("refuses refund before deadline or at exact deadline (one slot earlier refused)", async () => {
    const action = makeStoredAction("ESCROW_REFUND");
    for (const tooEarlyMs of [NOW_BEFORE_DEADLINE_MS, REFUND_DEADLINE_MS - 1000, REFUND_DEADLINE_MS]) {
      await assert.rejects(
        () =>
          buildRefundTx(action.id, {
            db: createMockDb(action),
            getScriptUtxos: async () => FAKE_SCRIPT_UTXOS,
            getBuyerUtxos: async () => FAKE_BUYER_UTXOS,
            createTxBuilder: () => createRecordingBuilder().builder,
            resolveKeyHash: mockResolveKeyHash,
            nowMs: () => tooEarlyMs,
          }),
        (err: unknown) => err instanceof SettlementTxError && err.code === "DEADLINE_NOT_PASSED",
      );
    }
  });
});

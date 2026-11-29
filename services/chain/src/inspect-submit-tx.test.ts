// Deterministic unit tests for T7.5 (`inspectSignedTx` and `submitTx`)
// Builds real unsigned transactions via T7.3 (`buildLockTx`) and T7.4 (`buildReleaseTx` / `buildRefundTx`),
// signs them with a real ephemeral test Ed25519 key (no secrets, no network), and mutates each field
// one at a time to verify every mismatch returns `{ ok: false, code: "TX_MISMATCH" }`.

import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign as cryptoSign, type KeyObject } from "node:crypto";
import { describe, it } from "node:test";
import {
  MeshTxBuilder,
  SLOT_CONFIG_NETWORK,
  cst,
  pubKeyAddress,
  serializeAddressObj,
  serializePlutusScript,
  unixTimeToEnclosingSlot,
  type UTxO,
} from "@meshsdk/core";
import { buildLockTx, type StoredOwnerRecord } from "./lock-tx.ts";
import {
  buildRefundTx,
  buildReleaseTx,
  loadEscrowValidatorCbor,
  type StoredLockChainRecord,
} from "./settlement-tx.ts";
import {
  inspectSignedTx,
  submitTx,
  type InspectTxDataReader,
  type StoredInspectActionRecord,
} from "./inspect-submit-tx.ts";

interface EphemeralSigner {
  readonly privateKey: KeyObject;
  readonly rawPubKeyHex: string;
  readonly keyHash: string;
  readonly preprodAddress: string;
}

function makeEphemeralSigner(): EphemeralSigner {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const rawPubKey = spki.subarray(spki.length - 32);
  const rawPubKeyHex = rawPubKey.toString("hex");
  const keyHash = String(cst.blake2b.hash(rawPubKey, 28)).toLowerCase();
  const preprodAddress = serializeAddressObj(pubKeyAddress(keyHash), 0);
  return { privateKey, rawPubKeyHex, keyHash, preprodAddress };
}

const BUYER = makeEphemeralSigner();
const SUPPLIER = makeEphemeralSigner();
const ATTACKER = makeEphemeralSigner();
const OTHER_SCRIPT = makeEphemeralSigner();

const VALIDATOR_CBOR = loadEscrowValidatorCbor();
const SCRIPT_ADDRESS = serializePlutusScript(
  { code: VALIDATOR_CBOR, version: "V3" },
  undefined,
  0,
).address;

const PROCUREMENT_ID = "proc-t75-001";
const OWNER_ID = "owner-t75-001";
const COMMITMENT_SALT = "77".repeat(32);
const REFUND_DEADLINE_ISO = "2026-12-03T12:00:00.000Z";
const REFUND_DEADLINE_MS = Date.parse(REFUND_DEADLINE_ISO);
const NOW_BEFORE_DEADLINE_MS = Date.parse("2026-12-03T11:00:00.000Z");
const NOW_AFTER_DEADLINE_MS = Date.parse("2026-12-03T12:05:00.000Z");

const LOCK_TX_HASH = "a".repeat(64);
const ESCROW_UTXO_REF = `${LOCK_TX_HASH}#0`;
const BUYER_FUNDING_TX_HASH = "b".repeat(64);
const BUYER_COLLATERAL_TX_HASH = "c".repeat(64);
const OTHER_TX_HASH = "d".repeat(64);

function makeOwner(): StoredOwnerRecord {
  return {
    id: OWNER_ID,
    owner_address: BUYER.preprodAddress,
    payment_key_hash: BUYER.keyHash,
  };
}

function makeLockRecord(overrides: Partial<StoredLockChainRecord> = {}): StoredLockChainRecord {
  return {
    tx_hash: LOCK_TX_HASH,
    escrow_utxo_ref: ESCROW_UTXO_REF,
    status: "CONFIRMED",
    settled: false,
    ...overrides,
  };
}

function makeAction(
  actionType: "ESCROW_LOCK" | "ESCROW_RELEASE" | "ESCROW_REFUND",
  overrides: {
    id?: string;
    procurement_id?: string;
    status?: string;
    commitment_salt?: string | null;
    payload?: Record<string, unknown>;
  } = {},
): StoredInspectActionRecord {
  const payload = {
    action_type: actionType,
    procurement_id: overrides.procurement_id ?? PROCUREMENT_ID,
    owner_id: OWNER_ID,
    supplier_id: "sup-t75-001",
    payee_address: SUPPLIER.preprodAddress,
    settlement_asset: "tADA",
    escrow_amount_tada: "5.000000",
    escrow_script_address: SCRIPT_ADDRESS,
    refund_deadline: REFUND_DEADLINE_ISO,
    expiry: "2026-12-03T11:30:00.000Z",
    nonce: `nonce-${actionType.toLowerCase()}`,
    ...(overrides.payload ?? {}),
  };
  const canonicalPayload = JSON.stringify(payload);
  const actionHash = createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
  return {
    id: overrides.id ?? `act-${actionType.toLowerCase()}-001`,
    procurement_id: overrides.procurement_id ?? PROCUREMENT_ID,
    owner_id: OWNER_ID,
    action_type: actionType,
    status: overrides.status ?? "APPROVED",
    canonical_payload: canonicalPayload,
    action_hash: actionHash,
    commitment_salt: overrides.commitment_salt === undefined ? COMMITMENT_SALT : overrides.commitment_salt,
  };
}

function makeDb(
  action: StoredInspectActionRecord | null,
  owner: StoredOwnerRecord | null = makeOwner(),
  lockRecord: StoredLockChainRecord | null = makeLockRecord(),
): InspectTxDataReader {
  return {
    async getActionById(id: string) {
      return action && action.id === id ? action : null;
    },
    async getOwnerById(id: string) {
      return owner && owner.id === id ? owner : null;
    },
    async getLockTransactionByProcurementId(pid: string) {
      return lockRecord && action && action.procurement_id === pid ? lockRecord : null;
    },
  };
}

function makeOfflineMeshBuilder(extraUtxos: readonly UTxO[] = []): MeshTxBuilder {
  const allUtxos = [...BUYER_UTXOS, ...extraUtxos];
  return new MeshTxBuilder({
    fetcher: {
      async fetchUTxOs(hash: string, index?: number) {
        return allUtxos.filter(
          (u) => u.input.txHash === hash && (index === undefined || u.input.outputIndex === index),
        );
      },
      async fetchAddressUTxOs(address: string) {
        return allUtxos.filter((u) => u.output.address === address);
      },
      async fetchProtocolParameters() {
        return undefined;
      },
    } as never,
    evaluator: {
      async evaluateTx() {
        return [{ tag: "SPEND", index: 0, budget: { mem: 500_000, steps: 200_000_000 } }];
      },
    },
  });
}

const BUYER_UTXOS: UTxO[] = [
  {
    input: { txHash: BUYER_FUNDING_TX_HASH, outputIndex: 0 },
    output: {
      address: BUYER.preprodAddress,
      amount: [{ unit: "lovelace", quantity: "25000000" }],
    },
  },
  {
    input: { txHash: BUYER_COLLATERAL_TX_HASH, outputIndex: 1 },
    output: {
      address: BUYER.preprodAddress,
      amount: [{ unit: "lovelace", quantity: "5000000" }],
    },
  },
];

function signCstTx(unsignedHex: string, signer: EphemeralSigner): string {
  const tx = cst.Transaction.fromCbor(cst.HexBlob(unsignedHex));
  const txHashHex = String(tx.getId()).toLowerCase();
  const sigHex = cryptoSign(null, Buffer.from(txHashHex, "hex"), signer.privateKey).toString("hex");
  const vkeyWitness = new cst.VkeyWitness(
    cst.Ed25519PublicKeyHex(signer.rawPubKeyHex),
    cst.Ed25519SignatureHex(sigHex),
  );
  const ws = tx.witnessSet();
  ws.setVkeys(cst.CborSet.fromCore([vkeyWitness.toCore()], cst.VkeyWitness.fromCore));
  tx.setWitnessSet(ws);
  return String(tx.toCbor());
}

function mutateAndResign(
  signedHex: string,
  mutate: (tx: cst.Transaction, body: cst.TransactionBody) => void,
  signer: EphemeralSigner | null = BUYER,
): string {
  const tx = cst.Transaction.fromCbor(cst.HexBlob(signedHex));
  const body = tx.body();
  mutate(tx, body);
  tx.setBody(body);
  const unsigned = String(tx.toCbor());
  return signer ? signCstTx(unsigned, signer) : unsigned;
}

async function buildSignedLockFixture(): Promise<{
  action: StoredInspectActionRecord;
  signedTx: string;
  scriptUtxo: UTxO;
}> {
  const action = makeAction("ESCROW_LOCK");
  const built = await buildLockTx(action.id, {
    scriptAddress: SCRIPT_ADDRESS,
    db: makeDb(action),
    getBuyerUtxos: async () => BUYER_UTXOS,
    createTxBuilder: () => makeOfflineMeshBuilder(),
    nowMs: () => NOW_BEFORE_DEADLINE_MS,
  });
  const signedTx = signCstTx(built.unsignedTxCborHex, BUYER);

  // Extract inline datum CBOR from the lock tx script output to form a realistic script UTxO for T7.4
  const decoded = cst.Transaction.fromCbor(cst.HexBlob(signedTx));
  const scriptOut = decoded.body().outputs().find((o) => o.address().toBech32() === SCRIPT_ADDRESS);
  const inlineDatum = scriptOut?.datum()?.asInlineData();
  assert.ok(inlineDatum, "lock tx must contain inline datum");
  const scriptUtxo: UTxO = {
    input: { txHash: LOCK_TX_HASH, outputIndex: 0 },
    output: {
      address: SCRIPT_ADDRESS,
      amount: [{ unit: "lovelace", quantity: "5000000" }],
      plutusData: String(inlineDatum.toCbor()),
    },
  };
  return { action, signedTx, scriptUtxo };
}

async function buildSignedReleaseFixture(scriptUtxo: UTxO): Promise<{
  action: StoredInspectActionRecord;
  signedTx: string;
}> {
  const action = makeAction("ESCROW_RELEASE");
  const built = await buildReleaseTx(action.id, {
    db: makeDb(action),
    getScriptUtxos: async () => [scriptUtxo],
    getBuyerUtxos: async () => BUYER_UTXOS,
    createTxBuilder: () => makeOfflineMeshBuilder([scriptUtxo]),
    nowMs: () => NOW_BEFORE_DEADLINE_MS,
  });
  return { action, signedTx: signCstTx(built.unsignedTxCborHex, BUYER) };
}

async function buildSignedRefundFixture(scriptUtxo: UTxO): Promise<{
  action: StoredInspectActionRecord;
  signedTx: string;
}> {
  const action = makeAction("ESCROW_REFUND");
  const built = await buildRefundTx(action.id, {
    db: makeDb(action),
    getScriptUtxos: async () => [scriptUtxo],
    getBuyerUtxos: async () => BUYER_UTXOS,
    createTxBuilder: () => makeOfflineMeshBuilder([scriptUtxo]),
    nowMs: () => NOW_AFTER_DEADLINE_MS,
  });
  return { action, signedTx: signCstTx(built.unsignedTxCborHex, BUYER) };
}

describe("T7.5 — inspectSignedTx (ESCROW_LOCK)", () => {
  it("accepts a valid signed ESCROW_LOCK built by T7.3 and returns its txHash", async () => {
    const { action, signedTx } = await buildSignedLockFixture();
    const res = await inspectSignedTx(signedTx, action.id, { db: makeDb(action) });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.match(res.txHash, /^[0-9a-f]{64}$/);
      assert.equal(res.txHash, String(cst.Transaction.fromCbor(cst.HexBlob(signedTx)).getId()));
    }
  });

  it("rejects wrong script address, amount -1/+1 lovelace, extra output, wrong signer, missing/corrupt witness, and tampered actionId", async () => {
    const { action, signedTx } = await buildSignedLockFixture();

    // 1. Wrong script address
    const wrongScriptTx = mutateAndResign(signedTx, (_tx, body) => {
      const outs = body.outputs();
      const idx = outs.findIndex((o) => o.address().toBech32() === SCRIPT_ADDRESS);
      const orig = outs[idx];
      const replacement = new cst.TransactionOutput(
        cst.Address.fromBech32(OTHER_SCRIPT.preprodAddress),
        orig.amount(),
      );
      const origDatum = orig.datum();
      if (origDatum) replacement.setDatum(origDatum);
      outs[idx] = replacement;
      body.setOutputs(outs);
    });
    const rScript = await inspectSignedTx(wrongScriptTx, action.id, { db: makeDb(action) });
    assert.equal(rScript.ok, false);
    if (!rScript.ok) assert.equal(rScript.code, "TX_MISMATCH");

    // 2. Amount -1 and +1 lovelace
    for (const badCoin of [4_999_999n, 5_000_001n]) {
      const badAmtTx = mutateAndResign(signedTx, (_tx, body) => {
        const outs = body.outputs();
        const idx = outs.findIndex((o) => o.address().toBech32() === SCRIPT_ADDRESS);
        const orig = outs[idx];
        const replacement = new cst.TransactionOutput(orig.address(), new cst.Value(badCoin));
        const origDatum = orig.datum();
        if (origDatum) replacement.setDatum(origDatum);
        outs[idx] = replacement;
        body.setOutputs(outs);
      });
      const rAmt = await inspectSignedTx(badAmtTx, action.id, { db: makeDb(action) });
      assert.equal(rAmt.ok, false);
      if (!rAmt.ok) assert.equal(rAmt.code, "TX_MISMATCH");
    }

    // 3. Extra output to third-party address
    const extraOutTx = mutateAndResign(signedTx, (_tx, body) => {
      const outs = body.outputs();
      outs.push(
        new cst.TransactionOutput(
          cst.Address.fromBech32(ATTACKER.preprodAddress),
          new cst.Value(2_000_000n),
        ),
      );
      body.setOutputs(outs);
    });
    const rExtra = await inspectSignedTx(extraOutTx, action.id, { db: makeDb(action) });
    assert.equal(rExtra.ok, false);
    if (!rExtra.ok) assert.equal(rExtra.code, "TX_MISMATCH");

    // 4. Wrong signer (signed by attacker)
    const wrongSignerTx = mutateAndResign(signedTx, () => {}, ATTACKER);
    const rSigner = await inspectSignedTx(wrongSignerTx, action.id, { db: makeDb(action) });
    assert.equal(rSigner.ok, false);
    if (!rSigner.ok) assert.equal(rSigner.code, "TX_MISMATCH");

    // 5. Missing witness
    const noWitnessTx = mutateAndResign(
      signedTx,
      (tx) => {
        const ws = tx.witnessSet();
        ws.setVkeys(cst.CborSet.fromCore([], cst.VkeyWitness.fromCore));
        tx.setWitnessSet(ws);
      },
      null,
    );
    const rNoWit = await inspectSignedTx(noWitnessTx, action.id, { db: makeDb(action) });
    assert.equal(rNoWit.ok, false);
    if (!rNoWit.ok) assert.equal(rNoWit.code, "TX_MISMATCH");

    // 6. Corrupted signature over valid body
    const corruptSigTx = mutateAndResign(
      signedTx,
      (tx) => {
        const ws = tx.witnessSet();
        const origW = ws.vkeys()!.values()[0];
        const origSig = String(origW.signature());
        const flipped = (origSig.startsWith("a") ? "b" : "a") + origSig.slice(1);
        const badW = new cst.VkeyWitness(origW.vkey(), cst.Ed25519SignatureHex(flipped));
        ws.setVkeys(cst.CborSet.fromCore([badW.toCore()], cst.VkeyWitness.fromCore));
        tx.setWitnessSet(ws);
      },
      null,
    );
    const rCorrupt = await inspectSignedTx(corruptSigTx, action.id, { db: makeDb(action) });
    assert.equal(rCorrupt.ok, false);
    if (!rCorrupt.ok) assert.equal(rCorrupt.code, "TX_MISMATCH");

    // 7. Excessive fee
    const highFeeTx = mutateAndResign(signedTx, (_tx, body) => {
      body.setFee(6_000_000n);
    });
    const rFee = await inspectSignedTx(highFeeTx, action.id, { db: makeDb(action) });
    assert.equal(rFee.ok, false);
    if (!rFee.ok) assert.equal(rFee.code, "TX_MISMATCH");

    // 8. Tampered actionId (another action's transaction)
    const otherAction = makeAction("ESCROW_LOCK", {
      id: "act-other-002",
      payload: { nonce: "different-nonce" },
    });
    const rOther = await inspectSignedTx(signedTx, otherAction.id, { db: makeDb(otherAction) });
    assert.equal(rOther.ok, false);
    if (!rOther.ok) assert.equal(rOther.code, "TX_MISMATCH");

    // 9. Malformed CBOR
    const rBadCbor = await inspectSignedTx("not-valid-cbor", action.id, { db: makeDb(action) });
    assert.equal(rBadCbor.ok, false);
    if (!rBadCbor.ok) assert.equal(rBadCbor.code, "TX_MISMATCH");
  });

  it("rejects each of the 5 inline datum fields mutated one at a time", async () => {
    const { action, signedTx } = await buildSignedLockFixture();

    const mutateDatumField = (fieldIndex: number): string =>
      mutateAndResign(signedTx, (_tx, body) => {
        const outs = body.outputs();
        const idx = outs.findIndex((o) => o.address().toBech32() === SCRIPT_ADDRESS);
        const orig = outs[idx];
        const constr = orig.datum()!.asInlineData()!.asConstrPlutusData()!;
        const list = constr.getData();
        const items: cst.PlutusData[] = [];
        for (let i = 0; i < list.getLength(); i++) {
          items.push(list.get(i));
        }
        if (fieldIndex === 0 || fieldIndex === 1) {
          items[fieldIndex] = cst.PlutusData.newBytes(Buffer.from(ATTACKER.keyHash, "hex"));
        } else if (fieldIndex === 2) {
          items[fieldIndex] = cst.PlutusData.newInteger(5_000_001n);
        } else if (fieldIndex === 3) {
          items[fieldIndex] = cst.PlutusData.newInteger(BigInt(REFUND_DEADLINE_MS + 1000));
        } else if (fieldIndex === 4) {
          items[fieldIndex] = cst.PlutusData.newBytes(Buffer.from("f".repeat(64), "hex"));
        }
        const newList = new cst.PlutusList();
        for (const item of items) newList.add(item);
        const newData = cst.PlutusData.newConstrPlutusData(new cst.ConstrPlutusData(0n, newList));
        const replacement = new cst.TransactionOutput(orig.address(), orig.amount());
        replacement.setDatum(cst.Datum.newInlineData(newData));
        outs[idx] = replacement;
        body.setOutputs(outs);
      });

    for (const fieldIndex of [0, 1, 2, 3, 4]) {
      const mutated = mutateDatumField(fieldIndex);
      const res = await inspectSignedTx(mutated, action.id, { db: makeDb(action) });
      assert.equal(res.ok, false, `Expected datum field ${String(fieldIndex)} mutation to fail`);
      if (!res.ok) assert.equal(res.code, "TX_MISMATCH");
    }
  });
});

describe("T7.5 — inspectSignedTx (ESCROW_RELEASE and ESCROW_REFUND)", () => {
  it("accepts valid signed ESCROW_RELEASE and ESCROW_REFUND built by T7.4", async () => {
    const { scriptUtxo } = await buildSignedLockFixture();
    const rel = await buildSignedReleaseFixture(scriptUtxo);
    const ref = await buildSignedRefundFixture(scriptUtxo);

    const rRel = await inspectSignedTx(rel.signedTx, rel.action.id, { db: makeDb(rel.action) });
    assert.equal(rRel.ok, true, JSON.stringify(rRel));

    const rRef = await inspectSignedTx(ref.signedTx, ref.action.id, { db: makeDb(ref.action) });
    assert.equal(rRef.ok, true, JSON.stringify(rRef));
  });

  it("rejects release with different spent input, wrong redeemer, extra redeemer, missing required signer, underpayment, or extra output", async () => {
    const { scriptUtxo } = await buildSignedLockFixture();
    const { action, signedTx } = await buildSignedReleaseFixture(scriptUtxo);

    // 1. Different spent input
    const diffInputTx = mutateAndResign(signedTx, (_tx, body) => {
      const inputs = body.inputs().values();
      const replaced = inputs.map((inp) =>
        String(inp.transactionId()).toLowerCase() === LOCK_TX_HASH
          ? new cst.TransactionInput(cst.TransactionId(OTHER_TX_HASH), 0n)
          : inp,
      );
      body.setInputs(cst.CborSet.fromCore(replaced.map((i) => i.toCore()), cst.TransactionInput.fromCore));
    });
    const rInp = await inspectSignedTx(diffInputTx, action.id, { db: makeDb(action) });
    assert.equal(rInp.ok, false);
    if (!rInp.ok) assert.equal(rInp.code, "TX_MISMATCH");

    // 2. Wrong redeemer (Refund Constr 1 instead of Release Constr 0)
    const wrongRedTx = mutateAndResign(signedTx, (tx) => {
      const ws = tx.witnessSet();
      const red = ws.redeemers()!.values()[0];
      red.setData(cst.PlutusData.newConstrPlutusData(new cst.ConstrPlutusData(1n, new cst.PlutusList())));
      ws.setRedeemers(cst.Redeemers.fromCore([red.toCore()]));
      tx.setWitnessSet(ws);
    });
    const rRed = await inspectSignedTx(wrongRedTx, action.id, { db: makeDb(action) });
    assert.equal(rRed.ok, false);
    if (!rRed.ok) assert.equal(rRed.code, "TX_MISMATCH");

    // 3. Extra script input / extra redeemer
    const extraRedTx = mutateAndResign(signedTx, (tx) => {
      const ws = tx.witnessSet();
      const red = ws.redeemers()!.values()[0];
      const red2 = new cst.Redeemer(
        cst.RedeemerTag.Spend,
        red.index() + 1n,
        red.data(),
        red.exUnits(),
      );
      ws.setRedeemers(cst.Redeemers.fromCore([red.toCore(), red2.toCore()]));
      tx.setWitnessSet(ws);
    });
    const rExtraRed = await inspectSignedTx(extraRedTx, action.id, { db: makeDb(action) });
    assert.equal(rExtraRed.ok, false);
    if (!rExtraRed.ok) assert.equal(rExtraRed.code, "TX_MISMATCH");

    // 4. Missing required signer
    const noReqSignerTx = mutateAndResign(signedTx, (_tx, body) => {
      body.setRequiredSigners(cst.CborSet.fromCore([], cst.Hash.fromCore));
    });
    const rReq = await inspectSignedTx(noReqSignerTx, action.id, { db: makeDb(action) });
    assert.equal(rReq.ok, false);
    if (!rReq.ok) assert.equal(rReq.code, "TX_MISMATCH");

    // 5. Underpay supplier by 1 lovelace
    const underpayTx = mutateAndResign(signedTx, (_tx, body) => {
      const outs = body.outputs();
      const idx = outs.findIndex((o) => o.address().toBech32() === SUPPLIER.preprodAddress);
      outs[idx] = new cst.TransactionOutput(outs[idx].address(), new cst.Value(4_999_999n));
      body.setOutputs(outs);
    });
    const rUnder = await inspectSignedTx(underpayTx, action.id, { db: makeDb(action) });
    assert.equal(rUnder.ok, false);
    if (!rUnder.ok) assert.equal(rUnder.code, "TX_MISMATCH");

    // 6. Extra output to third-party address
    const extraOutTx = mutateAndResign(signedTx, (_tx, body) => {
      const outs = body.outputs();
      outs.push(
        new cst.TransactionOutput(
          cst.Address.fromBech32(ATTACKER.preprodAddress),
          new cst.Value(1_500_000n),
        ),
      );
      body.setOutputs(outs);
    });
    const rExtraOut = await inspectSignedTx(extraOutTx, action.id, { db: makeDb(action) });
    assert.equal(rExtraOut.ok, false);
    if (!rExtraOut.ok) assert.equal(rExtraOut.code, "TX_MISMATCH");
  });

  it("rejects refund with validity range before or equal to deadline, missing validity start, or non-buyer output", async () => {
    const { scriptUtxo } = await buildSignedLockFixture();
    const { action, signedTx } = await buildSignedRefundFixture(scriptUtxo);

    // 1. Validity start at exact deadline (must be strictly after)
    const exactDeadlineSlot = unixTimeToEnclosingSlot(REFUND_DEADLINE_MS, SLOT_CONFIG_NETWORK.preprod);
    const earlyRefundTx = mutateAndResign(signedTx, (_tx, body) => {
      body.setValidityStartInterval(cst.Slot(exactDeadlineSlot));
    });
    const rEarly = await inspectSignedTx(earlyRefundTx, action.id, { db: makeDb(action) });
    assert.equal(rEarly.ok, false);
    if (!rEarly.ok) assert.equal(rEarly.code, "TX_MISMATCH");

    // 2. Missing validity start
    const noStartTx = mutateAndResign(signedTx, (_tx, body) => {
      body.setValidityStartInterval(undefined);
    });
    const rNoStart = await inspectSignedTx(noStartTx, action.id, { db: makeDb(action) });
    assert.equal(rNoStart.ok, false);
    if (!rNoStart.ok) assert.equal(rNoStart.code, "TX_MISMATCH");

    // 3. Output to non-buyer address
    const nonBuyerTx = mutateAndResign(signedTx, (_tx, body) => {
      const outs = body.outputs();
      outs.push(
        new cst.TransactionOutput(
          cst.Address.fromBech32(SUPPLIER.preprodAddress),
          new cst.Value(1_500_000n),
        ),
      );
      body.setOutputs(outs);
    });
    const rNonBuyer = await inspectSignedTx(nonBuyerTx, action.id, { db: makeDb(action) });
    assert.equal(rNonBuyer.ok, false);
    if (!rNonBuyer.ok) assert.equal(rNonBuyer.code, "TX_MISMATCH");
  });
});

describe("T7.5 — submitTx(signedTx, deps)", () => {
  it("submits signed tx through injected submitter and returns txHash", async () => {
    const { action, signedTx } = await buildSignedLockFixture();
    const inspected = await inspectSignedTx(signedTx, action.id, { db: makeDb(action) });
    assert.equal(inspected.ok, true);

    const calls: string[] = [];
    const submitted = await submitTx(signedTx, {
      submitter: {
        async submitTx(txHex: string) {
          calls.push(txHex);
          return inspected.ok ? inspected.txHash : "";
        },
      },
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0], signedTx);
    if (inspected.ok) {
      assert.equal(submitted.txHash, inspected.txHash);
    }
  });

  it("refuses malformed CBOR without calling submitter", async () => {
    let called = false;
    await assert.rejects(() =>
      submitTx("zz-not-cbor", {
        submitter: {
          async submitTx() {
            called = true;
            return "a".repeat(64);
          },
        },
      }),
    );
    assert.equal(called, false);
  });
});

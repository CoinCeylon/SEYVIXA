// Deterministic unit tests for T7.6:
//   POST /api/escrows
//   POST /api/escrows/:id/release
//   POST /api/escrows/:id/refund
//
// Uses Fastify `app.inject`, a real owner session cookie from `/api/auth/login`,
// an in-memory `Queryable` fake (no live Postgres needed), and real `@seyvixa/chain`
// builders (`buildLockTx`, `buildReleaseTx`, `buildRefundTx`) with offline `MeshTxBuilder`.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  MeshTxBuilder,
  cst,
  pubKeyAddress,
  serializeAddressObj,
  serializePlutusScript,
  type UTxO,
} from "@meshsdk/core";
import { loadEscrowValidatorCbor } from "@seyvixa/chain";
import { buildApp } from "./app.ts";
import type { Queryable } from "./agent-auth.ts";

const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "22222222-2222-4222-8222-222222222222";
const PROCUREMENT_ID = "33333333-3333-4333-8333-333333333333";
const LOCK_ACTION_ID = "44444444-4444-4444-8444-444444444444";
const RELEASE_ACTION_ID = "55555555-5555-4555-8555-555555555555";
const REFUND_ACTION_ID = "66666666-6666-4666-8666-666666666666";
const OTHER_OWNER_ACTION_ID = "77777777-7777-4777-8777-777777777777";
const PENDING_ACTION_ID = "88888888-8888-4888-8888-888888888888";
const WRONG_TYPE_ACTION_ID = "99999999-9999-4999-8999-999999999999";

const BUYER_KEY_HASH = "aa".repeat(28);
const SUPPLIER_KEY_HASH = "bb".repeat(28);
const BUYER_ADDR = serializeAddressObj(pubKeyAddress(BUYER_KEY_HASH), 0);
const SUPPLIER_ADDR = serializeAddressObj(pubKeyAddress(SUPPLIER_KEY_HASH), 0);
const VALIDATOR_CBOR = loadEscrowValidatorCbor();
const SCRIPT_ADDR = serializePlutusScript({ code: VALIDATOR_CBOR, version: "V3" }, undefined, 0).address;
const COMMITMENT_SALT = "77".repeat(32);
const LOCK_TX_HASH = "ab".repeat(32);

const REFUND_DEADLINE_ISO = "2026-12-03T12:00:00.000Z";
const NOW_BEFORE_DEADLINE = new Date("2026-12-03T11:00:00.000Z");
const NOW_AFTER_DEADLINE = new Date("2026-12-03T12:05:00.000Z");

const BUYER_UTXOS: UTxO[] = [
  {
    input: { txHash: "11".repeat(32), outputIndex: 0 },
    output: { address: BUYER_ADDR, amount: [{ unit: "lovelace", quantity: "25000000" }] },
  },
  {
    input: { txHash: "22".repeat(32), outputIndex: 1 },
    output: { address: BUYER_ADDR, amount: [{ unit: "lovelace", quantity: "5000000" }] },
  },
];

type ActionFixture = {
  id: string;
  procurement_id: string;
  owner_id: string;
  action_type: string;
  status: string;
  canonical_payload: string;
  action_hash: string;
  commitment_salt: string | null;
  external_ref: string | null;
};

function makePayload(actionType: string): { canonical_payload: string; action_hash: string } {
  const obj = {
    action_type: actionType,
    procurement_id: PROCUREMENT_ID,
    owner_id: OWNER_A,
    supplier_id: "sup-001",
    payee_address: SUPPLIER_ADDR,
    settlement_asset: "tADA",
    escrow_amount_tada: "5.000000",
    escrow_script_address: SCRIPT_ADDR,
    refund_deadline: REFUND_DEADLINE_ISO,
    expiry: "2026-12-03T11:30:00.000Z",
    nonce: "t76-nonce-001",
  };
  const canonical_payload = JSON.stringify(obj);
  const action_hash = createHash("sha256").update(canonical_payload, "utf8").digest("hex");
  return { canonical_payload, action_hash };
}

function makeFakeDb(actions: ActionFixture[]): Queryable {
  return {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes("FROM users WHERE id = $1")) {
        const id = params[0] as string;
        if (id === OWNER_A) {
          return {
            rows: [{ id: OWNER_A, owner_address: BUYER_ADDR, payment_key_hash: BUYER_KEY_HASH }],
          };
        }
        return { rows: [] };
      }
      if (sql.includes("FROM actions") && sql.includes("WHERE id = $1 AND owner_id = $2")) {
        const [id, ownerId] = params as [string, string];
        const row = actions.find((a) => a.id === id && a.owner_id === ownerId);
        return { rows: row ? [row] : [] };
      }
      if (sql.includes("action_type = 'ESCROW_LOCK' AND status = 'SUCCEEDED'")) {
        const [pid, ownerId] = params as [string, string];
        const row = actions.find(
          (a) =>
            a.procurement_id === pid &&
            a.owner_id === ownerId &&
            a.action_type === "ESCROW_LOCK" &&
            a.status === "SUCCEEDED",
        );
        return { rows: row ? [{ id: row.id, external_ref: row.external_ref }] : [] };
      }
      if (sql.includes("FROM chain_transactions")) {
        const txHash = params[0] as string;
        if (txHash === LOCK_TX_HASH) {
          return {
            rows: [
              {
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                tx_hash: LOCK_TX_HASH,
                escrow_utxo_ref: `${LOCK_TX_HASH}#0`,
                status: "CONFIRMED",
              },
            ],
          };
        }
        return { rows: [] };
      }
      if (sql.includes("action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')")) {
        const [pid, ownerId] = params as [string, string];
        const settled = actions.some(
          (a) =>
            a.procurement_id === pid &&
            a.owner_id === ownerId &&
            (a.action_type === "ESCROW_RELEASE" || a.action_type === "ESCROW_REFUND") &&
            a.status === "SUCCEEDED",
        );
        return { rows: settled ? [{ "?column?": 1 }] : [] };
      }
      return { rows: [] };
    },
  };
}

function makeOfflineBuilder(extraUtxos: readonly UTxO[] = []): MeshTxBuilder {
  const all = [...BUYER_UTXOS, ...extraUtxos];
  return new MeshTxBuilder({
    fetcher: {
      async fetchUTxOs(hash: string, index?: number) {
        return all.filter(
          (u) => u.input.txHash === hash && (index === undefined || u.input.outputIndex === index),
        );
      },
      async fetchAddressUTxOs(address: string) {
        return all.filter((u) => u.output.address === address);
      },
    } as never,
    evaluator: {
      async evaluateTx() {
        return [{ tag: "SPEND", index: 0, budget: { mem: 500_000, steps: 200_000_000 } }];
      },
    },
  });
}

async function loginAndGetCookie(app: ReturnType<typeof buildApp>): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { login: "owner@example.com", password: "test-password-123" },
  });
  assert.equal(res.statusCode, 200);
  const setCookie = res.headers["set-cookie"];
  assert.ok(typeof setCookie === "string");
  return setCookie.split(";")[0];
}

describe("T7.6 — Escrow prepare endpoints (POST /api/escrows, /:id/release, /:id/refund)", () => {
  it("returns identical unsigned lock tx for the same stored action, rejects extra fields, wrong owner (404), and non-approved/wrong-type actions", async () => {
    const lockPayload = makePayload("ESCROW_LOCK");
    const releasePayload = makePayload("ESCROW_RELEASE");

    const actions: ActionFixture[] = [
      {
        id: LOCK_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_LOCK",
        status: "APPROVED",
        ...lockPayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
      {
        id: OTHER_OWNER_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_B,
        action_type: "ESCROW_LOCK",
        status: "APPROVED",
        ...lockPayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
      {
        id: PENDING_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_LOCK",
        status: "PENDING_APPROVAL",
        ...lockPayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
      {
        id: WRONG_TYPE_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_RELEASE",
        status: "APPROVED",
        ...releasePayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
    ];

    const app = buildApp({
      db: makeFakeDb(actions),
      ownerId: OWNER_A,
      ownerLogin: { login: "owner@example.com", password: "test-password-123" },
      integrityKey: "test-integrity-key",
      logger: false,
      now: () => NOW_BEFORE_DEADLINE,
      escrowPrepare: {
        scriptAddress: SCRIPT_ADDR,
        getBuyerUtxos: async () => [BUYER_UTXOS[0]],
        createLockTxBuilder: () => makeOfflineBuilder(),
      },
    });

    // Unauthenticated -> 401
    const unauth = await app.inject({
      method: "POST",
      url: "/api/escrows",
      payload: { action_id: LOCK_ACTION_ID },
    });
    assert.equal(unauth.statusCode, 401);

    const cookie = await loginAndGetCookie(app);

    // Same stored action gives the exact same unsigned transaction
    const res1 = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: LOCK_ACTION_ID },
    });
    assert.equal(res1.statusCode, 200);
    const body1 = res1.json() as { action_id: string; action_type: string; unsigned_tx: string };
    assert.equal(body1.action_id, LOCK_ACTION_ID);
    assert.equal(body1.action_type, "ESCROW_LOCK");
    assert.match(body1.unsigned_tx, /^[0-9a-f]+$/i);

    const res2 = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: LOCK_ACTION_ID },
    });
    assert.equal(res2.statusCode, 200);
    assert.equal((res2.json() as { unsigned_tx: string }).unsigned_tx, body1.unsigned_tx);

    // Extra fields in body rejected (strict -> 400)
    const extraField = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: LOCK_ACTION_ID, escrow_amount_tada: "99.000000" },
    });
    assert.equal(extraField.statusCode, 400);

    // Another owner's action_id -> 404
    const otherOwner = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: OTHER_OWNER_ACTION_ID },
    });
    assert.equal(otherOwner.statusCode, 404);

    // Pending (unapproved) action -> 409
    const pending = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: PENDING_ACTION_ID },
    });
    assert.equal(pending.statusCode, 409);

    // Wrong action_type -> 409
    const wrongType = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: WRONG_TYPE_ACTION_ID },
    });
    assert.equal(wrongType.statusCode, 409);

    await app.close();
  });

  it("refuses release/refund before lock SUCCEEDED, then builds unsigned release and refund (after deadline) once lock SUCCEEDED", async () => {
    const lockPayload = makePayload("ESCROW_LOCK");
    const releasePayload = makePayload("ESCROW_RELEASE");
    const refundPayload = makePayload("ESCROW_REFUND");

    let currentNow = NOW_BEFORE_DEADLINE;
    const lockAction: ActionFixture = {
      id: LOCK_ACTION_ID,
      procurement_id: PROCUREMENT_ID,
      owner_id: OWNER_A,
      action_type: "ESCROW_LOCK",
      status: "APPROVED", // Not yet SUCCEEDED!
      ...lockPayload,
      commitment_salt: COMMITMENT_SALT,
      external_ref: null,
    };
    const actions: ActionFixture[] = [
      lockAction,
      {
        id: RELEASE_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_RELEASE",
        status: "APPROVED",
        ...releasePayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
      {
        id: REFUND_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_REFUND",
        status: "APPROVED",
        ...refundPayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
    ];

    // First prepare the lock tx so we have a realistic inline datum for scriptUtxo
    const scriptUtxos: UTxO[] = [];
    const app = buildApp({
      db: makeFakeDb(actions),
      ownerId: OWNER_A,
      ownerLogin: { login: "owner@example.com", password: "test-password-123" },
      integrityKey: "test-integrity-key",
      logger: false,
      now: () => currentNow,
      escrowPrepare: {
        scriptAddress: SCRIPT_ADDR,
        getBuyerUtxos: async () => BUYER_UTXOS,
        getScriptUtxos: async () => scriptUtxos,
        createLockTxBuilder: () => makeOfflineBuilder(),
        createSettlementTxBuilder: () => makeOfflineBuilder(scriptUtxos),
      },
    });
    const cookie = await loginAndGetCookie(app);

    const lockRes = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: LOCK_ACTION_ID },
    });
    assert.equal(lockRes.statusCode, 200);
    const lockTx = cst.Transaction.fromCbor(cst.HexBlob((lockRes.json() as { unsigned_tx: string }).unsigned_tx));
    const scriptOut = lockTx.body().outputs().find((o) => o.address().toBech32() === SCRIPT_ADDR);
    const inlineDatum = scriptOut?.datum()?.asInlineData();
    assert.ok(inlineDatum);
    scriptUtxos.push({
      input: { txHash: LOCK_TX_HASH, outputIndex: 0 },
      output: {
        address: SCRIPT_ADDR,
        amount: [{ unit: "lovelace", quantity: "5000000" }],
        plutusData: String(inlineDatum.toCbor()),
      },
    });

    // Release BEFORE lock SUCCEEDED -> refused (409)
    const relBeforeLock = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/release`,
      headers: { cookie },
      payload: { action_id: RELEASE_ACTION_ID },
    });
    assert.equal(relBeforeLock.statusCode, 409);

    // Refund BEFORE lock SUCCEEDED -> refused (409)
    const refBeforeLock = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/refund`,
      headers: { cookie },
      payload: { action_id: REFUND_ACTION_ID },
    });
    assert.equal(refBeforeLock.statusCode, 409);

    // Now mark lock as SUCCEEDED with external_ref = LOCK_TX_HASH
    lockAction.status = "SUCCEEDED";
    lockAction.external_ref = LOCK_TX_HASH;

    // Extra field on release rejected -> 400
    const relExtra = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/release`,
      headers: { cookie },
      payload: { action_id: RELEASE_ACTION_ID, payee_address: BUYER_ADDR },
    });
    assert.equal(relExtra.statusCode, 400);

    // Release after lock SUCCEEDED -> 200 with deterministic unsigned tx
    const relOk1 = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/release`,
      headers: { cookie },
      payload: { action_id: RELEASE_ACTION_ID },
    });
    assert.equal(relOk1.statusCode, 200);
    const relOk2 = await app.inject({
      method: "POST",
      url: `/api/escrows/${LOCK_ACTION_ID}/release`,
      headers: { cookie },
      payload: { action_id: RELEASE_ACTION_ID },
    });
    assert.equal(relOk2.statusCode, 200);
    // Both calls target the exact same escrow output, payout, redeemer, and required signer
    const relTx1 = cst.Transaction.fromCbor(cst.HexBlob((relOk1.json() as { unsigned_tx: string }).unsigned_tx));
    const relTx2 = cst.Transaction.fromCbor(cst.HexBlob((relOk2.json() as { unsigned_tx: string }).unsigned_tx));
    assert.deepEqual(
      relTx1.body().outputs().filter((o) => o.address().toBech32() === SUPPLIER_ADDR).map((o) => o.amount().coin()),
      relTx2.body().outputs().filter((o) => o.address().toBech32() === SUPPLIER_ADDR).map((o) => o.amount().coin()),
    );
    assert.deepEqual(
      relTx1.body().requiredSigners()?.values().map((h) => h.value()),
      relTx2.body().requiredSigners()?.values().map((h) => h.value()),
    );

    // Refund before deadline -> 409
    const refTooEarly = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/refund`,
      headers: { cookie },
      payload: { action_id: REFUND_ACTION_ID },
    });
    assert.equal(refTooEarly.statusCode, 409);

    // Refund after deadline -> 200 with unsigned tx
    currentNow = NOW_AFTER_DEADLINE;
    const refOk = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/refund`,
      headers: { cookie },
      payload: { action_id: REFUND_ACTION_ID },
    });
    assert.equal(refOk.statusCode, 200);
    assert.equal((refOk.json() as { action_type: string }).action_type, "ESCROW_REFUND");
    assert.match((refOk.json() as { unsigned_tx: string }).unsigned_tx, /^[0-9a-f]+$/i);

    await app.close();
  });

  it("fails closed (409) when chain_transactions lock row is missing or escrow_utxo_ref is null (never guesses #0)", async () => {
    const lockPayload = makePayload("ESCROW_LOCK");
    const releasePayload = makePayload("ESCROW_RELEASE");
    const refundPayload = makePayload("ESCROW_REFUND");

    const actions: ActionFixture[] = [
      {
        id: LOCK_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_LOCK",
        status: "SUCCEEDED",
        ...lockPayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: LOCK_TX_HASH,
      },
      {
        id: RELEASE_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_RELEASE",
        status: "APPROVED",
        ...releasePayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
      {
        id: REFUND_ACTION_ID,
        procurement_id: PROCUREMENT_ID,
        owner_id: OWNER_A,
        action_type: "ESCROW_REFUND",
        status: "APPROVED",
        ...refundPayload,
        commitment_salt: COMMITMENT_SALT,
        external_ref: null,
      },
    ];

    // Case 1: chain_transactions row missing completely
    // Case 2: chain_transactions row exists but escrow_utxo_ref is null
    for (const mode of ["missing_row", "null_utxo_ref"] as const) {
      const baseDb = makeFakeDb(actions);
      const db: Queryable = {
        async query(sql: string, params: unknown[] = []) {
          if (sql.includes("FROM chain_transactions")) {
            if (mode === "missing_row") return { rows: [] };
            return {
              rows: [
                {
                  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                  tx_hash: LOCK_TX_HASH,
                  escrow_utxo_ref: null,
                  status: "CONFIRMED",
                },
              ],
            };
          }
          return baseDb.query(sql, params);
        },
      };

      const app = buildApp({
        db,
        ownerId: OWNER_A,
        ownerLogin: { login: "owner@example.com", password: "test-password-123" },
        integrityKey: "test-integrity-key",
        logger: false,
        now: () => NOW_AFTER_DEADLINE,
        escrowPrepare: {
          scriptAddress: SCRIPT_ADDR,
          getBuyerUtxos: async () => BUYER_UTXOS,
          getScriptUtxos: async () => [],
          createSettlementTxBuilder: () => makeOfflineBuilder(),
        },
      });
      const cookie = await loginAndGetCookie(app);

      const relRes = await app.inject({
        method: "POST",
        url: `/api/escrows/${PROCUREMENT_ID}/release`,
        headers: { cookie },
        payload: { action_id: RELEASE_ACTION_ID },
      });
      assert.equal(relRes.statusCode, 409, `release must fail closed on ${mode}`);

      const refRes = await app.inject({
        method: "POST",
        url: `/api/escrows/${PROCUREMENT_ID}/refund`,
        headers: { cookie },
        payload: { action_id: REFUND_ACTION_ID },
      });
      assert.equal(refRes.statusCode, 409, `refund must fail closed on ${mode}`);

      await app.close();
    }
  });

  it("returns 503 ESCROW_PREPARE_UNAVAILABLE (not generic 500) when escrowPrepare is unconfigured", async () => {
    const app = buildApp({
      db: makeFakeDb([]),
      ownerId: OWNER_A,
      ownerLogin: { login: "owner@example.com", password: "test-password-123" },
      integrityKey: "test-integrity-key",
      secureCookie: false,
      logger: false,
    });
    const cookie = await loginAndGetCookie(app);

    const lockRes = await app.inject({
      method: "POST",
      url: "/api/escrows",
      headers: { cookie },
      payload: { action_id: LOCK_ACTION_ID },
    });
    assert.equal(lockRes.statusCode, 503);
    assert.deepEqual(lockRes.json(), {
      error: "ESCROW_PREPARE_UNAVAILABLE",
      message: "Escrow preparation is not configured on this server.",
    });

    const releaseRes = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/release`,
      headers: { cookie },
      payload: { action_id: RELEASE_ACTION_ID },
    });
    assert.equal(releaseRes.statusCode, 503);
    assert.equal(releaseRes.json().error, "ESCROW_PREPARE_UNAVAILABLE");

    const refundRes = await app.inject({
      method: "POST",
      url: `/api/escrows/${PROCUREMENT_ID}/refund`,
      headers: { cookie },
      payload: { action_id: REFUND_ACTION_ID },
    });
    assert.equal(refundRes.statusCode, 503);
    assert.equal(refundRes.json().error, "ESCROW_PREPARE_UNAVAILABLE");

    await app.close();
  });
});

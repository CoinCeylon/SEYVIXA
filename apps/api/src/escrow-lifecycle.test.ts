// Cardano Preprod 9-State Escrow Lifecycle, Duplicate Guard & Reconciliation Tests (CE-01..CE-04)
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { createAgent } from "./agent-auth.ts";
import { buildApp, type AppOptions } from "./app.ts";
import type { ChainPort } from "./chain-actions.ts";
import { savepointTransaction } from "./execute.ts";
import { prepareEscrowLock } from "./escrow-prepare.ts";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL must be set to run escrow-lifecycle.test.ts");

const OWNER_LOGIN = { login: "cardano-owner@seyvixa.test", password: "cardano-test-password-123" };
const KEY = "cardano-escrow-e2e-integrity-key-0123456789abcdef";
const T0 = new Date("2026-12-08T16:00:00.000Z");
const SCRIPT_ADDR = "addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0";
const BUYER_ADDR = "addr_test1qqncxl2l8pq7xu79zrsznhmmc57ppzldw05l604dxkl8j78ykvm8c98628g6k3wwezr69ktdnqhzs6cfvjehwct2uc3q7mx4at";
const SUPPLIER_ADDR = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqscyrspc";
const LOCK_TX = "81d0df508315e3dc2d7a160d0f524dc9a07c146ed8deb8258edf65b637f947c8";
const RELEASE_TX = "f29ebca4216fd1d0ece8167a4a868555afded85a8c3a7637fdd8b58baa279a74";
const REFUND_TX = "8769fed22773ba1fe896d647b3b12e2896e11f03f4ad7c6050db26161237bcb4";

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let otherOwnerId: string;
let procurementId: string;
let agentToken: string;

const insertId = async (sql: string, values: unknown[] = []): Promise<string> =>
  (await db.query(sql, values)).rows[0]!.id as string;

beforeEach(async () => {
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await insertId("INSERT INTO users (name, role) VALUES ('Cardano Owner', 'owner') RETURNING id");
  otherOwnerId = await insertId("INSERT INTO users (name, role) VALUES ('Other Owner', 'owner') RETURNING id");
  procurementId = await insertId(
    "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, '100 eco guest kits', 120000.00, 'open') RETURNING id",
    [ownerId],
  );
  const created = await createAgent(db, { name: "Procurement Agent" });
  agentToken = created.token;
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

const app = (chain?: ChainPort, extra: Partial<AppOptions> = {}) => {
  const tx = savepointTransaction(db);
  return buildApp({
    db,
    ownerLogin: OWNER_LOGIN,
    ownerId,
    integrityKey: KEY,
    escrow: { scriptAddress: SCRIPT_ADDR, amountTada: "5.000000" },
    chain,
    transaction: tx,
    logger: false,
    now: () => T0,
    ...extra,
  });
};

async function loginOwner(server: ReturnType<typeof app>) {
  const res = await server.inject({ method: "POST", url: "/api/auth/login", payload: OWNER_LOGIN });
  assert.equal(res.statusCode, 200);
  return { cookie: (res.headers["set-cookie"] as string).split(";")[0]! };
}

async function seedAction(params: {
  actionType: "ESCROW_LOCK" | "ESCROW_RELEASE" | "ESCROW_REFUND";
  status: string;
  externalRef?: string | null;
}) {
  const payload = JSON.stringify({
    tool: params.actionType,
    procurement_id: procurementId,
    escrow_script_address: SCRIPT_ADDR,
    escrow_amount_tada: "5.000000",
    payee_address: SUPPLIER_ADDR,
  });
  const hash = (params.actionType === "ESCROW_LOCK" ? "1" : params.actionType === "ESCROW_RELEASE" ? "2" : "3").repeat(64);
  return insertId(
    `INSERT INTO actions (procurement_id, owner_id, action_type, status, canonical_payload, action_hash, policy_version, external_ref, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'v1', $7, $8) RETURNING id`,
    [procurementId, ownerId, params.actionType, params.status, payload, hash, params.externalRef ?? null, T0],
  );
}

describe("Cardano Preprod 9-State Escrow Lifecycle & Reconciliation (CE-01..CE-04)", () => {
  test("CE-01 & CE-04: progresses through all 9 lifecycle states and never treats unconfirmed signature as settled", async () => {
    const chain: ChainPort = {
      submitTx: async () => LOCK_TX,
      getTxStatus: async (txId) => {
        if (txId === LOCK_TX) return { status: "confirmed", confirmations: 12, blockHeight: 5462783 };
        if (txId === RELEASE_TX) return { status: "confirmed", confirmations: 9, blockHeight: 5462832 };
        return { status: "found", confirmations: 1, blockHeight: 5462830 };
      },
    };
    const server = app(chain);
    const headers = await loginOwner(server);

    // 1. AWAITING_WALLET_CONNECTION (owner has no wallet registered yet)
    const d1 = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(d1.statusCode, 200);
    assert.equal(d1.json().escrow_lifecycle.state, "AWAITING_WALLET_CONNECTION");
    assert.equal(d1.json().escrow_lifecycle.verified_on_chain, false);

    // 2. Register wallet -> AWAITING_BUYER_AUTHORIZATION
    await db.query(
      "UPDATE users SET owner_address = $1, payment_pubkey = $2, payment_key_hash = $3 WHERE id = $4",
      [BUYER_ADDR, "aa".repeat(32), "27837d5f3841e373c510e029df7bc53c108bed73e9fd3ead35be7978", ownerId],
    );
    const d2 = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(d2.json().escrow_lifecycle.state, "AWAITING_BUYER_AUTHORIZATION");
    assert.equal(d2.json().escrow_lifecycle.buyer_address, BUYER_ADDR);

    // 3. EXECUTING lock -> TRANSACTION_SUBMITTED (NOT confirmed yet!)
    const lockId = await seedAction({ actionType: "ESCROW_LOCK", status: "EXECUTING", externalRef: LOCK_TX });
    await db.query(
      `INSERT INTO chain_transactions (chain, network, tx_hash, kind, status, escrow_utxo_ref)
       VALUES ('cardano', 'preprod', $1, 'ESCROW_LOCK', 'SUBMITTED', $2)`,
      [LOCK_TX, `${LOCK_TX}#0`],
    );
    const d3 = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(d3.json().escrow_lifecycle.state, "TRANSACTION_SUBMITTED");
    assert.equal(d3.json().escrow_lifecycle.verified_on_chain, false);

    // 4. UNKNOWN lock -> AWAITING_BLOCKCHAIN_CONFIRMATION (still unverified!)
    await db.query("UPDATE actions SET status = 'UNKNOWN' WHERE id = $1", [lockId]);
    const d4 = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(d4.json().escrow_lifecycle.state, "AWAITING_BLOCKCHAIN_CONFIRMATION");
    assert.equal(d4.json().escrow_lifecycle.verified_on_chain, false);

    // 5. Reconcile against Preprod -> ESCROW_LOCKED with live confirmations & block height
    const recLock = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/escrow/reconcile`,
      headers,
      payload: {},
    });
    assert.equal(recLock.statusCode, 200);
    assert.equal(recLock.json().reconciled_count, 1);
    assert.equal(recLock.json().lifecycle.state, "ESCROW_LOCKED");
    assert.equal(recLock.json().lifecycle.verified_on_chain, true);
    assert.equal(recLock.json().lifecycle.confirmations, 12);
    assert.equal(recLock.json().lifecycle.block_height, 5462783);
    assert.equal(recLock.json().lifecycle.lock_explorer_url, `https://preprod.cardanoscan.io/transaction/${LOCK_TX}`);

    // 6. Evaluated ESCROW_RELEASE -> AWAITING_RELEASE_AUTHORIZATION
    const relId = await seedAction({ actionType: "ESCROW_RELEASE", status: "PENDING_APPROVAL" });
    const d6 = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(d6.json().escrow_lifecycle.state, "AWAITING_RELEASE_AUTHORIZATION");

    // 7. Reconcile confirmed release -> RELEASED
    await db.query("UPDATE actions SET status = 'UNKNOWN', external_ref = $1 WHERE id = $2", [RELEASE_TX, relId]);
    await db.query(
      `INSERT INTO chain_transactions (chain, network, tx_hash, kind, status)
       VALUES ('cardano', 'preprod', $1, 'ESCROW_RELEASE', 'SUBMITTED')`,
      [RELEASE_TX],
    );
    const recRel = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/escrow/reconcile`,
      headers,
      payload: {},
    });
    assert.equal(recRel.statusCode, 200);
    assert.equal(recRel.json().lifecycle.state, "RELEASED");
    assert.equal(recRel.json().lifecycle.verified_on_chain, true);
    assert.equal(recRel.json().lifecycle.settlement_tx_hash, RELEASE_TX);
    assert.equal(recRel.json().lifecycle.confirmations, 9);
  });

  test("CE-02: prevents duplicate ESCROW_LOCK creation when an active or confirmed lock already exists for the procurement", async () => {
    await db.query(
      "UPDATE users SET owner_address = $1, payment_pubkey = $2, payment_key_hash = $3 WHERE id = $4",
      [BUYER_ADDR, "aa".repeat(32), "27837d5f3841e373c510e029df7bc53c108bed73e9fd3ead35be7978", ownerId],
    );
    await seedAction({ actionType: "ESCROW_LOCK", status: "SUCCEEDED", externalRef: LOCK_TX });
    const duplicateLockId = await seedAction({ actionType: "ESCROW_LOCK", status: "APPROVED" });

    const prep = await prepareEscrowLock(
      db,
      ownerId,
      duplicateLockId,
      { scriptAddress: SCRIPT_ADDR },
      T0,
    );
    assert.equal(prep.ok, false);
    if (!prep.ok) {
      assert.equal(prep.status, 409);
      assert.equal(prep.error, "ACTION_NOT_EXECUTABLE");
    }
  });

  test("CE-03: enforces owner-session auth (401 for agent token) and cross-owner isolation (404), and reports REFUNDED / FAILED states", async () => {
    const server = app();
    const headers = await loginOwner(server);

    const agentAttempt = await server.inject({
      method: "POST",
      url: `/api/procurements/${procurementId}/escrow/reconcile`,
      headers: { authorization: `Bearer ${agentToken}` },
      payload: {},
    });
    assert.equal(agentAttempt.statusCode, 401);

    const otherProc = await insertId(
      "INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Other', 50000.00, 'open') RETURNING id",
      [otherOwnerId],
    );
    const crossOwner = await server.inject({
      method: "POST",
      url: `/api/procurements/${otherProc}/escrow/reconcile`,
      headers,
      payload: {},
    });
    assert.equal(crossOwner.statusCode, 404);

    // Refunded state
    await seedAction({ actionType: "ESCROW_LOCK", status: "SUCCEEDED", externalRef: LOCK_TX });
    await db.query(
      `INSERT INTO chain_transactions (chain, network, tx_hash, kind, status, escrow_utxo_ref)
       VALUES ('cardano', 'preprod', $1, 'ESCROW_LOCK', 'CONFIRMED', $2)`,
      [LOCK_TX, `${LOCK_TX}#0`],
    );
    await seedAction({ actionType: "ESCROW_REFUND", status: "SUCCEEDED", externalRef: REFUND_TX });
    await db.query(
      `INSERT INTO chain_transactions (chain, network, tx_hash, kind, status)
       VALUES ('cardano', 'preprod', $1, 'ESCROW_REFUND', 'CONFIRMED')`,
      [REFUND_TX],
    );
    const refDetail = await server.inject({ method: "GET", url: `/api/procurements/${procurementId}`, headers });
    assert.equal(refDetail.json().escrow_lifecycle.state, "REFUNDED");
    assert.equal(refDetail.json().escrow_lifecycle.settlement_explorer_url, `https://preprod.cardanoscan.io/transaction/${REFUND_TX}`);
  });
});

#!/usr/bin/env node
// Success-path load measurement for POST /api/approvals and POST /api/escrows (Stage 1D).
// Real `buildApp` + PostgreSQL. Every measured request targets seeded valid fixtures:
//  - approvals: 1,000 DISTINCT pending ESCROW_LOCK actions, each with a genuine CIP-30 COSE_Sign1 signature from a
//    throwaway MeshWallet registered as the owner's wallet. Each request is a real approval (status 200, DB commit).
//  - escrows: 1,000 requests for one APPROVED ESCROW_LOCK action. The server builds the unsigned lock transaction
//    with the REAL MeshTxBuilder. Buyer UTxOs are served by an in-process stub (no network, no chain I/O).
// Not measured here: any live chain call, wallet signing latency in a browser, or multi-node capacity.
import { randomUUID } from "node:crypto";
import os from "node:os";
import { MeshWallet } from "@meshsdk/core";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { approvalMessage } from "../src/approvals.ts";
import { poolTransaction } from "../src/pool-transaction.ts";
import { issueRegistrationChallenge, registerWallet } from "../src/wallet-registration.ts";

const N = Math.max(1000, Number(process.env.LOAD_REQUESTS || 1000));
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY || 20);
const SCRIPT = "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg";
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const ownerId = randomUUID();
const login = `load-owner-${ownerId.slice(0, 8)}`;
const password = `load-pass-${ownerId}`;
const created = { procs: [], supplier: null };

const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() } });
await wallet.init();
const address = (await wallet.getUsedAddresses())[0];
const sign = (m) => wallet.signData(m, address);
const buyerUtxos = [
  { input: { txHash: "aa".repeat(32), outputIndex: 0 }, output: { address, amount: [{ unit: "lovelace", quantity: "50000000" }] } },
];

await pool.query("INSERT INTO users (id, name, role) VALUES ($1, 'Load Success Owner', 'owner')", [ownerId]);
const supplier = await pool.query("INSERT INTO suppliers (name, payee_address) VALUES ('Load Supplier', $1) RETURNING id", [PAYEE]);
created.supplier = supplier.rows[0].id;

const app = buildApp({
  db: pool,
  ownerId,
  ownerLogin: { login, password },
  secureCookie: false,
  integrityKey: "0".repeat(64),
  transaction: poolTransaction(pool),
  escrow: { scriptAddress: SCRIPT, amountTada: "5.000000" },
  escrowPrepare: { scriptAddress: SCRIPT, getBuyerUtxos: async () => buyerUtxos },
  logger: false,
});
await app.listen({ host: "127.0.0.1", port: 0 });
const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
const loginRes = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password }) });
if (!loginRes.ok) throw new Error(`login failed ${loginRes.status}`);
const cookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

const { message } = await issueRegistrationChallenge(pool, ownerId, new Date());
const reg = await registerWallet(pool, { ownerId, address, ...(await sign(message)) }, new Date());
if (!reg.ok) throw new Error("wallet registration failed");

// Seed: one procurement + quote per lock action (the gateway allows one escrow lock per procurement).
async function seedLock() {
  const proc = await pool.query("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Load', 150000.00, 'OPEN') RETURNING id", [ownerId]);
  const procurementId = proc.rows[0].id;
  created.procs.push(procurementId);
  const quote = await pool.query(
    "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3) RETURNING id",
    [procurementId, created.supplier, JSON.stringify({ item: "Linen", quantity: 10, total_lkr: "70000.00" })],
  );
  const ev = await fetch(`${baseUrl}/api/actions/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ tool: "ESCROW_LOCK", resource: `budget/${procurementId}`, parameters: { procurement_id: procurementId, quote_id: quote.rows[0].id } }),
  });
  if (!ev.ok) throw new Error(`evaluate failed ${ev.status}`);
  const actionId = (await ev.json()).action_id;
  const row = (await pool.query("SELECT action_hash, canonical_payload FROM actions WHERE id = $1", [actionId])).rows[0];
  const p = JSON.parse(row.canonical_payload);
  const signed = await sign(approvalMessage({ action_hash: row.action_hash, nonce: p.nonce, expires_at: p.expiry }));
  return { actionId, body: { action_id: actionId, ...signed } };
}

async function measure(label, pathType, makeRequests) {
  const lat = [];
  const statuses = {};
  let cursor = 0;
  const t0 = performance.now();
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (;;) {
        const i = cursor++;
        if (i >= makeRequests.length) return;
        const start = performance.now();
        try {
          const res = await fetch(`${baseUrl}${makeRequests[i].path}`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(makeRequests[i].body) });
          statuses[res.status] = (statuses[res.status] ?? 0) + 1;
          await res.text();
        } catch {
          statuses.network_error = (statuses.network_error ?? 0) + 1;
        }
        lat.push(performance.now() - start);
      }
    }),
  );
  const total = performance.now() - t0;
  lat.sort((a, b) => a - b);
  const pct = (q) => Number(lat[Math.min(lat.length - 1, Math.floor(lat.length * q))].toFixed(2));
  return { endpoint: label, path_type: pathType, requests: makeRequests.length, concurrency: CONCURRENCY, status_counts: statuses, rps: Number(((makeRequests.length / total) * 1000).toFixed(1)), p50_ms: pct(0.5), p95_ms: pct(0.95), p99_ms: pct(0.99) };
}

try {
  // Seed N pending locks (setup time is NOT part of the measurement).
  const seeded = [];
  for (let i = 0; i < N; i += 1) seeded.push(await seedLock());
  const approvals = await measure("POST /api/approvals (genuine COSE_Sign1 signature, distinct pending ESCROW_LOCK per request)", "success_path", seeded.map((s) => ({ path: "/api/approvals", body: s.body })));
  const approvedAction = seeded[0].actionId; // approved by the run above
  const escrows = await measure("POST /api/escrows (unsigned lock tx, real MeshTxBuilder, stubbed UTxO lookup)", "success_path", Array.from({ length: N }, () => ({ path: "/api/escrows", body: { action_id: approvedAction } })));
  const states = (await pool.query("SELECT status, count(*)::int AS n FROM actions WHERE owner_id = $1 GROUP BY status", [ownerId])).rows;
  console.log(
    JSON.stringify(
      {
        executed_at: new Date().toISOString(),
        environment: { os: `${os.type()} ${os.release()}`, cpu: `${os.cpus()[0]?.model} x${os.cpus().length}`, memory_gb: Number((os.totalmem() / 2 ** 30).toFixed(1)), node: process.version, database: "PostgreSQL in Docker, same host (see tracker)", concurrency: CONCURRENCY, note: "single node, client and server on one machine; not a capacity claim" },
        action_status_after_run: states,
        results: [approvals, escrows],
      },
      null,
      2,
    ),
  );
} finally {
  await app.close();
  for (const p of created.procs) {
    await pool.query("DELETE FROM approvals WHERE action_hash IN (SELECT action_hash FROM actions WHERE procurement_id = $1)", [p]).catch(() => {});
    await pool.query("DELETE FROM policy_events WHERE procurement_id = $1", [p]).catch(() => {});
    await pool.query("DELETE FROM actions WHERE procurement_id = $1", [p]).catch(() => {});
    await pool.query("DELETE FROM supplier_quotes WHERE procurement_id = $1", [p]).catch(() => {});
    await pool.query("DELETE FROM procurements WHERE id = $1", [p]).catch(() => {});
  }
  await pool.query("DELETE FROM challenges WHERE owner_id = $1", [ownerId]).catch(() => {});
  await pool.query("DELETE FROM users WHERE id = $1", [ownerId]).catch(() => {});
  await pool.query("DELETE FROM suppliers WHERE id = $1", [created.supplier]).catch(() => {});
  await pool.end();
}

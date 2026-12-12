#!/usr/bin/env node
// Workstream 9 — Local HTTP Load Benchmark (apps/api/scripts/load-benchmark.mjs)
// Measures real status-code distributions, throughput, and p50/p95/p99 latency over >= 1,000
// requests per route against the REAL SEYVIXA `buildApp` Fastify server backed by PostgreSQL.
//
// Strict honesty rules:
// - Every route reports its exact HTTP status-code distribution (`status_counts`).
// - Routes returning 4xx / early exits are explicitly labelled `path_type: "rejection_path"`
//   and NEVER presented as full flow performance.
// - Routes returning 200 OK on seeded valid fixtures are labelled `path_type: "success_path"`.
// - p95 and p99 are reported ONLY when `requests >= 1000`.
// - Local single-node Windows + Docker PostgreSQL measurements only — NOT production capacity claims.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

const TOTAL_REQUESTS = Math.max(1000, Number(process.env.LOAD_REQUESTS || 1000));
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY || 20);

const pubKeyDoc = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "tools/verifier/fixtures/simulated-demo-public-key.json"), "utf8"),
);
const sampleReceipt = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "tools/verifier/fixtures/simulated-receipt-full.json"), "utf8"),
);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const ownerId = randomUUID();
const procId = randomUUID();
const receiptId = randomUUID();
const loginUser = `load-owner-${ownerId.slice(0, 8)}`;
const loginPass = `load-pass-${ownerId}`;

await pool.query(`INSERT INTO users (id, name, role) VALUES ($1, 'Load Benchmark Owner', 'owner')`, [ownerId]);
await pool.query(
  `INSERT INTO procurements (id, owner_id, description, budget, status) VALUES ($1, $2, 'Load benchmark procurement', 120000.00, 'OPEN')`,
  [procId, ownerId],
);
await pool.query(
  `INSERT INTO receipts (id, procurement_id, view, payload, signature, key_id)
   VALUES ($1, $2, 'verification', $3, $4, $5)`,
  [
    receiptId,
    procId,
    JSON.stringify({ ...sampleReceipt, receipt_id: receiptId, procurement_id: procId }),
    String(sampleReceipt.signature ?? "sig"),
    String(pubKeyDoc.kid ?? "kid"),
  ],
);

const app = buildApp({
  db: pool,
  ownerId,
  ownerLogin: { login: loginUser, password: loginPass },
  secureCookie: false,
  integrityKey: "0".repeat(64),
  transaction: poolTransaction(pool),
  receiptVerify: {
    trustedFingerprint: String(pubKeyDoc.fingerprint),
    verifyDeps: {
      publicKeyDoc: pubKeyDoc,
      verifyOwnerApproval: () => true,
      chainReader: {
        async getTransaction() {
          return { kind: "not_found" };
        },
      },
    },
  },
  logger: false,
});

await app.listen({ host: "127.0.0.1", port: 0 });
const addr = app.server.address();
const port = typeof addr === "object" && addr ? addr.port : 0;
const baseUrl = `http://127.0.0.1:${port}`;

const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ login: loginUser, password: loginPass }),
});
if (!loginRes.ok) {
  throw new Error(`Owner login failed: HTTP ${loginRes.status}`);
}
const sessionCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

async function runEndpoint(spec) {
  const latencies = [];
  const statusCounts = {};
  let cursor = 0;
  const t0 = performance.now();

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= TOTAL_REQUESTS) break;
      const reqStart = performance.now();
      try {
        const res = await fetch(`${baseUrl}${spec.path}`, {
          method: spec.method,
          headers: {
            ...(spec.auth ? { Cookie: sessionCookie } : {}),
            ...(spec.body ? { "Content-Type": "application/json" } : {}),
          },
          ...(spec.body ? { body: JSON.stringify(spec.body) } : {}),
        });
        const code = String(res.status);
        statusCounts[code] = (statusCounts[code] ?? 0) + 1;
        await res.text();
      } catch {
        statusCounts.network_error = (statusCounts.network_error ?? 0) + 1;
      }
      latencies.push(performance.now() - reqStart);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const totalMs = performance.now() - t0;
  latencies.sort((a, b) => a - b);
  const pct = (p) =>
    Number((latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0).toFixed(2));

  return {
    endpoint: `${spec.method} ${spec.label}`,
    path_type: spec.pathType,
    requests: TOTAL_REQUESTS,
    concurrency: CONCURRENCY,
    status_counts: statusCounts,
    rps: Number(((TOTAL_REQUESTS / totalMs) * 1000).toFixed(1)),
    p50_ms: pct(0.5),
    p95_ms: pct(0.95),
    p99_ms: pct(0.99),
  };
}

try {
  const missingId = randomUUID();
  const results = [
    await runEndpoint({
      method: "GET",
      path: "/healthz",
      label: "/healthz",
      pathType: "success_path",
      auth: false,
    }),
    await runEndpoint({
      method: "GET",
      path: "/readyz",
      label: "/readyz",
      pathType: "success_path",
      auth: false,
    }),
    await runEndpoint({
      method: "GET",
      path: `/api/procurements/${procId}`,
      label: "/api/procurements/:id (seeded valid procurement)",
      pathType: "success_path",
      auth: true,
    }),
    await runEndpoint({
      method: "GET",
      path: `/api/receipts/${receiptId}/verify`,
      label: "/api/receipts/:id/verify (seeded receipt + local verifier)",
      pathType: "success_path",
      auth: true,
    }),
    await runEndpoint({
      method: "POST",
      path: "/api/approvals",
      label: "/api/approvals (rejection path — unknown action_id)",
      pathType: "rejection_path",
      auth: true,
      body: { action_id: missingId, signature: "aa", key: "bb" },
    }),
    await runEndpoint({
      method: "POST",
      path: "/api/escrows",
      label: "/api/escrows (rejection path — escrowPrepare unconfigured, 503 fail-closed)",
      pathType: "rejection_path",
      auth: true,
      body: { action_id: missingId },
    }),
  ];

  console.log(
    JSON.stringify(
      {
        executed_at: new Date().toISOString(),
        environment: "local single-node Windows + Docker PostgreSQL (not a production capacity claim)",
        not_measured: [
          "POST /api/approvals (success path — COSE_Sign1 + DB commit): not measured",
          "POST /api/escrows (success path — unsigned Cardano tx build): not measured",
        ],
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await app.close();
  await pool.query("DELETE FROM receipts WHERE id = $1", [receiptId]);
  await pool.query("DELETE FROM procurements WHERE id = $1", [procId]);
  await pool.query("DELETE FROM users WHERE id = $1", [ownerId]);
  await pool.end();
}

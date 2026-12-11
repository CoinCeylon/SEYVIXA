#!/usr/bin/env node
// Workstream 9 — Local HTTP Load Benchmark (apps/api/scripts/load-benchmark.mjs)
// Measures real p50/p95/p99 latency and throughput against the REAL SEYVIXA `buildApp`
// Fastify server backed by PostgreSQL (`seyvixa_hardening_test`) across:
//   - GET  /healthz
//   - GET  /readyz
//   - POST /api/approvals          (authenticated owner approval route)
//   - POST /api/escrows            (authenticated owner escrow prepare route)
//   - GET  /api/receipts/:id/verify (authenticated owner receipt verification route)
// NOTE: Local single-node measurements only — never presented as production capacity claims.

import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

const TOTAL_REQUESTS = Number(process.env.LOAD_REQUESTS || 120);
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY || 15);
const TRUSTED_FP = "3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const ownerId = randomUUID();
const loginUser = `load-owner-${ownerId.slice(0, 8)}`;
const loginPass = `load-pass-${ownerId}`;

await pool.query(`INSERT INTO users (id, name, role) VALUES ($1, 'Load Benchmark Owner', 'owner')`, [ownerId]);

const app = buildApp({
  db: pool,
  ownerId,
  ownerLogin: { login: loginUser, password: loginPass },
  secureCookie: false,
  integrityKey: "0".repeat(64),
  transaction: poolTransaction(pool),
  receiptVerify: { trustedFingerprint: TRUSTED_FP },
  logger: false,
});

await app.listen({ host: "127.0.0.1", port: 0 });
const addr = app.server.address();
const port = typeof addr === "object" && addr ? addr.port : 0;
const baseUrl = `http://127.0.0.1:${port}`;

// Sign in as owner to obtain real session cookie
const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ login: loginUser, password: loginPass }),
});
if (!loginRes.ok) {
  throw new Error(`Owner login failed: HTTP ${loginRes.status}`);
}
const rawCookie = loginRes.headers.get("set-cookie") ?? "";
const sessionCookie = rawCookie.split(";")[0] ?? "";

async function runEndpoint(spec) {
  const latencies = [];
  let unexpectedStatus = 0;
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
        if (!spec.expectedStatuses.includes(res.status)) unexpectedStatus += 1;
        await res.text();
      } catch {
        unexpectedStatus += 1;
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
    requests: TOTAL_REQUESTS,
    concurrency: CONCURRENCY,
    unexpected_status_count: unexpectedStatus,
    rps: Number(((TOTAL_REQUESTS / totalMs) * 1000).toFixed(1)),
    p50_ms: pct(0.5),
    p95_ms: pct(0.95),
    p99_ms: pct(0.99),
  };
}

try {
  const missingId = randomUUID();
  const results = [
    await runEndpoint({ method: "GET", path: "/healthz", label: "/healthz", auth: false, expectedStatuses: [200] }),
    await runEndpoint({ method: "GET", path: "/readyz", label: "/readyz", auth: false, expectedStatuses: [200] }),
    await runEndpoint({
      method: "POST",
      path: "/api/approvals",
      label: "/api/approvals (auth + validation/DB path)",
      auth: true,
      body: { action_id: missingId, signature: "aa", key: "bb" },
      expectedStatuses: [400, 404],
    }),
    await runEndpoint({
      method: "POST",
      path: "/api/escrows",
      label: "/api/escrows (auth + prepare/DB path)",
      auth: true,
      body: { action_id: missingId },
      expectedStatuses: [400, 404, 500],
    }),
    await runEndpoint({
      method: "GET",
      path: `/api/receipts/${missingId}/verify`,
      label: "/api/receipts/:id/verify (auth + DB lookup path)",
      auth: true,
      expectedStatuses: [404],
    }),
  ];

  console.log(
    JSON.stringify(
      {
        executed_at: new Date().toISOString(),
        environment: "local single-node Windows + Docker PostgreSQL (not a production capacity claim)",
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await app.close();
  await pool.query("DELETE FROM users WHERE id = $1", [ownerId]);
  await pool.end();
}

#!/usr/bin/env node
// Workstream 9 — Local HTTP Load Benchmark (apps/api/scripts/load-benchmark.mjs)
// Measures real p50/p95/p99 latency and throughput against an ephemeral Fastify server
// running /healthz and /readyz with real PostgreSQL queries (seyvixa_hardening_test).

import Fastify from "fastify";
import pg from "pg";
import { registerObservabilityRoutes } from "../src/observability.ts";

const TOTAL_REQUESTS = Number(process.env.LOAD_REQUESTS || 200);
const CONCURRENCY = Number(process.env.LOAD_CONCURRENCY || 20);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const app = Fastify({ logger: false });
registerObservabilityRoutes(app, pool);

await app.listen({ host: "127.0.0.1", port: 0 });
const addr = app.server.address();
const port = typeof addr === "object" && addr ? addr.port : 0;
const baseUrl = `http://127.0.0.1:${port}`;

async function runEndpoint(pathName) {
  const latencies = [];
  let errors = 0;
  let cursor = 0;
  const t0 = performance.now();

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= TOTAL_REQUESTS) break;
      const reqStart = performance.now();
      try {
        const res = await fetch(`${baseUrl}${pathName}`);
        if (!res.ok) errors += 1;
        await res.text();
      } catch {
        errors += 1;
      }
      latencies.push(performance.now() - reqStart);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const totalMs = performance.now() - t0;
  latencies.sort((a, b) => a - b);
  const pct = (p) => Number((latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0).toFixed(2));

  return {
    endpoint: pathName,
    requests: TOTAL_REQUESTS,
    concurrency: CONCURRENCY,
    errors,
    rps: Number(((TOTAL_REQUESTS / totalMs) * 1000).toFixed(1)),
    p50_ms: pct(0.5),
    p95_ms: pct(0.95),
    p99_ms: pct(0.99),
  };
}

try {
  const healthz = await runEndpoint("/healthz");
  const readyz = await runEndpoint("/readyz");
  console.log(
    JSON.stringify(
      {
        executed_at: new Date().toISOString(),
        environment: "local single-node Windows + Docker PostgreSQL",
        results: [healthz, readyz],
      },
      null,
      2,
    ),
  );
} finally {
  await app.close();
  await pool.end();
}

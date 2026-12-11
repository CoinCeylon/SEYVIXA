// Workstream 9 — Production-Readiness Observability Foundation (Proposed D85).
// Provides:
//   - Secret & PII redaction for structured JSON logs (never logs sva_/svt_ tokens, private keys, cookies, or auth headers)
//   - Read-only /healthz (liveness), /readyz (PostgreSQL readiness), and /metrics (Prometheus text format)
//   - Zero weakening of existing security controls or Blueprint §7 routes.

import type { FastifyInstance } from "fastify";
import type { Queryable } from "./agent-auth.ts";

const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /\bsva_[A-Za-z0-9_-]{8,}\b/g,
  /\bsvt_[A-Za-z0-9_-]{8,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\b(?:preprod|mainnet|preview)[A-Za-z0-9]{32}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*\b/gi,
];

const SENSITIVE_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "private_key",
  "privatekey",
  "secret",
  "token",
  "signed_tx",
  "signedtx",
  "commitment_salt",
  "mnemonic",
]);

export function redactString(input: string): string {
  let out = input;
  for (const pat of SECRET_VALUE_PATTERNS) {
    out = out.replace(pat, "[REDACTED]");
  }
  return out;
}

export function redactSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[MAX_DEPTH]";
  if (typeof value === "string") return redactString(value);
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => redactSensitiveFields(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = redactSensitiveFields(v, depth + 1);
    }
  }
  return out;
}

export interface ApiMetrics {
  requestsTotal: number;
  responses2xx: number;
  responses4xx: number;
  responses5xx: number;
  startedAtMs: number;
}

export function registerObservabilityRoutes(app: FastifyInstance, db: Queryable): ApiMetrics {
  const metrics: ApiMetrics = {
    requestsTotal: 0,
    responses2xx: 0,
    responses4xx: 0,
    responses5xx: 0,
    startedAtMs: Date.now(),
  };

  app.addHook("onResponse", (_req, reply, done) => {
    metrics.requestsTotal += 1;
    const code = reply.statusCode;
    if (code >= 200 && code < 300) metrics.responses2xx += 1;
    else if (code >= 400 && code < 500) metrics.responses4xx += 1;
    else if (code >= 500) metrics.responses5xx += 1;
    done();
  });

  app.get("/healthz", async () => ({
    status: "ok",
    service: "seyvixa-api",
    uptime_seconds: Math.floor((Date.now() - metrics.startedAtMs) / 1000),
    timestamp: new Date().toISOString(),
  }));

  app.get("/readyz", async (_req, reply) => {
    try {
      await db.query("SELECT 1 AS ready");
      return reply.code(200).send({
        status: "ready",
        database: "connected",
        timestamp: new Date().toISOString(),
      });
    } catch {
      return reply.code(503).send({
        status: "not_ready",
        database: "unavailable",
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.get("/metrics", async (_req, reply) => {
    const uptime = Math.floor((Date.now() - metrics.startedAtMs) / 1000);
    const body = [
      "# HELP seyvixa_http_requests_total Total HTTP requests processed by SEYVIXA API",
      "# TYPE seyvixa_http_requests_total counter",
      `seyvixa_http_requests_total ${metrics.requestsTotal}`,
      `seyvixa_http_responses_2xx_total ${metrics.responses2xx}`,
      `seyvixa_http_responses_4xx_total ${metrics.responses4xx}`,
      `seyvixa_http_responses_5xx_total ${metrics.responses5xx}`,
      "# HELP seyvixa_process_uptime_seconds Process uptime in seconds",
      "# TYPE seyvixa_process_uptime_seconds gauge",
      `seyvixa_process_uptime_seconds ${uptime}`,
      "",
    ].join("\n");
    return reply.type("text/plain; version=0.0.4").send(body);
  });

  return metrics;
}

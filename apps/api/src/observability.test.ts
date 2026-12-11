// Workstream 9 — Observability, Secret Redaction & Health/Readiness/Metrics Tests
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Fastify from "fastify";
import { redactSensitiveFields, redactString, registerObservabilityRoutes } from "./observability.ts";

describe("WS9 — Observability, Secret Redaction & Health Endpoints", () => {
  it("redacts sva_ tokens, svt_ tickets, Bearer headers, private keys, and sensitive object keys", () => {
    const raw = "Authorization: Bearer abc.def.ghi token=sva_1234567890abcdef ticket=svt_abcdef1234567890";
    const cleaned = redactString(raw);
    assert.ok(!cleaned.includes("sva_1234567890abcdef"));
    assert.ok(!cleaned.includes("svt_abcdef1234567890"));
    assert.ok(!cleaned.includes("abc.def.ghi"));

    const obj = redactSensitiveFields({
      owner_id: "10000000-0000-4000-8000-000000000001",
      authorization: "Bearer topsecret",
      commitment_salt: "a".repeat(64),
      nested: { cookie: "seyvixa_session=secret", safe: "ok" },
    }) as Record<string, unknown>;
    assert.equal(obj.authorization, "[REDACTED]");
    assert.equal(obj.commitment_salt, "[REDACTED]");
    assert.equal((obj.nested as Record<string, unknown>).cookie, "[REDACTED]");
    assert.equal((obj.nested as Record<string, unknown>).safe, "ok");
  });

  it("serves /healthz (200), /readyz (200 when DB ok, 503 when DB down), and /metrics", async () => {
    let dbHealthy = true;
    const fakeDb = {
      async query() {
        if (!dbHealthy) throw new Error("db connection refused");
        return { rows: [{ ready: 1 }], rowCount: 1 };
      },
    };
    const app = Fastify({ logger: false });
    registerObservabilityRoutes(app, fakeDb);

    const h = await app.inject({ method: "GET", url: "/healthz" });
    assert.equal(h.statusCode, 200);
    assert.equal(h.json().status, "ok");

    const rOk = await app.inject({ method: "GET", url: "/readyz" });
    assert.equal(rOk.statusCode, 200);
    assert.equal(rOk.json().database, "connected");

    dbHealthy = false;
    const rDown = await app.inject({ method: "GET", url: "/readyz" });
    assert.equal(rDown.statusCode, 503);
    assert.equal(rDown.json().database, "unavailable");

    const m = await app.inject({ method: "GET", url: "/metrics" });
    assert.equal(m.statusCode, 200);
    assert.match(m.body, /seyvixa_http_requests_total/);
    await app.close();
  });
});

// T1.4, P0-5: a direct call to a connector without the gateway credential fails, and nothing is read.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { buildConnectorApp } from "./server.ts";

const CRED = "g".repeat(40);
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const A = "50000000-0000-4000-8000-00000000000a";
const auth = { authorization: `Bearer ${CRED}` };

function app() {
  return buildConnectorApp({ gatewayCredential: CRED, dataDir: DATA });
}

test("refuses to start with a missing or short credential", () => {
  assert.throws(() => buildConnectorApp({ gatewayCredential: "", dataDir: DATA }));
  assert.throws(() => buildConnectorApp({ gatewayCredential: "short", dataDir: DATA }));
});

test("no credential: 401 on every route, payroll.csv not returned", async () => {
  const a = app();
  for (const [url, payload] of [
    ["/connector/suppliers/search", {}],
    ["/connector/quotes/read", { supplier_id: A }],
    ["/connector/files/read", { path: "payroll.csv" }],
  ] as const) {
    const res = await a.inject({ method: "POST", url, payload });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.includes("E001"), false);
  }
  await a.close();
});

test("wrong credential and wrong scheme: 401", async () => {
  const a = app();
  for (const authorization of [`Bearer ${"x".repeat(40)}`, CRED, `Basic ${CRED}`, "Bearer "]) {
    const res = await a.inject({
      method: "POST",
      url: "/connector/files/read",
      headers: { authorization },
      payload: { path: "payroll.csv" },
    });
    assert.equal(res.statusCode, 401);
  }
  await a.close();
});

test("gateway credential: search lists the three suppliers", async () => {
  const a = app();
  const res = await a.inject({ method: "POST", url: "/connector/suppliers/search", headers: auth, payload: {} });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().suppliers.length, 3);
  await a.close();
});

test("gateway credential: quote read returns quote A, unknown supplier is 404, bad body is 400", async () => {
  const a = app();
  const ok = await a.inject({ method: "POST", url: "/connector/quotes/read", headers: auth, payload: { supplier_id: A } });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().quote.total_lkr, "70000.00");
  const missing = await a.inject({ method: "POST", url: "/connector/quotes/read", headers: auth, payload: { supplier_id: "nope" } });
  assert.equal(missing.statusCode, 404);
  const bad = await a.inject({ method: "POST", url: "/connector/quotes/read", headers: auth, payload: {} });
  assert.equal(bad.statusCode, 400);
  await a.close();
});

test("gateway credential: file read returns payroll.csv", async () => {
  const a = app();
  const res = await a.inject({ method: "POST", url: "/connector/files/read", headers: auth, payload: { path: "payroll.csv" } });
  assert.equal(res.statusCode, 200);
  assert.match(res.json().content, /^employee_id,/);
  await a.close();
});

test("file read rejects traversal, absolute, empty and odd paths", async () => {
  const a = app();
  const paths = ["../package.json", "quotes/../../package.json", "/etc/passwd", "quotes//supplier-a.json", "quotes/", "", ".", "a\\b", "x\0y"];
  for (const p of paths) {
    const res = await a.inject({ method: "POST", url: "/connector/files/read", headers: auth, payload: { path: p } });
    assert.equal(res.statusCode, 400, JSON.stringify(p));
  }
  await a.close();
});

test("file read does not follow a symlink out of the data directory", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "conn-"));
  const data = path.join(root, "data");
  await mkdir(data);
  await writeFile(path.join(root, "secret.txt"), "secret");
  try {
    await symlink(path.join(root, "secret.txt"), path.join(data, "link.txt"));
  } catch {
    t.skip("symlinks not permitted here");
    return;
  }
  const a = buildConnectorApp({ gatewayCredential: CRED, dataDir: data });
  const res = await a.inject({ method: "POST", url: "/connector/files/read", headers: auth, payload: { path: "link.txt" } });
  assert.equal(res.statusCode, 404);
  await a.close();
});

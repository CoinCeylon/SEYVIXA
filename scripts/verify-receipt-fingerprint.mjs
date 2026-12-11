#!/usr/bin/env node
// Verifies that keys/receipt-signing-public.json derives the published receipt-signing
// public key fingerprint and that README.md and docs/pitch-deck-script.md record the exact
// same fingerprint. Never touches or prints any private key.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPECTED_FINGERPRINT = "3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba";

const pubPath = path.join(ROOT, "keys", "receipt-signing-public.json");
const pub = JSON.parse(readFileSync(pubPath, "utf8"));

if (typeof pub.public_key_hex !== "string" || !/^[0-9a-f]{64}$/.test(pub.public_key_hex)) {
  console.error("FAIL: keys/receipt-signing-public.json has invalid public_key_hex");
  process.exit(1);
}

const derived = createHash("sha256").update(Buffer.from(pub.public_key_hex, "hex")).digest("hex");

const checks = [
  {
    name: "Derived SHA-256(public_key_hex) matches expected published fingerprint",
    ok: derived === EXPECTED_FINGERPRINT,
    detail: `derived=${derived}`,
  },
  {
    name: "keys/receipt-signing-public.json fingerprint field matches derived fingerprint",
    ok: pub.fingerprint === derived,
    detail: `file=${pub.fingerprint}`,
  },
  {
    name: "keys/receipt-signing-public.json kid matches first 16 hex chars of fingerprint",
    ok: pub.kid === derived.slice(0, 16),
    detail: `kid=${pub.kid}`,
  },
];

for (const relDoc of ["README.md", path.join("docs", "pitch-deck-script.md")]) {
  const text = readFileSync(path.join(ROOT, relDoc), "utf8");
  checks.push({
    name: `${relDoc} contains exact published fingerprint`,
    ok: text.includes(EXPECTED_FINGERPRINT),
    detail: text.includes(EXPECTED_FINGERPRINT) ? "matched" : "MISSING",
  });
}

let failed = false;
for (const c of checks) {
  console.log(`${c.ok ? "[PASS]" : "[FAIL]"} ${c.name} (${c.detail})`);
  if (!c.ok) failed = true;
}

if (failed) process.exit(1);
console.log(`VERIFIED: published receipt public key fingerprint ${EXPECTED_FINGERPRINT} is consistent.`);

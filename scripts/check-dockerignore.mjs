#!/usr/bin/env node
// Static regression check for .dockerignore secret-exclusion rules (D63, D70).
// Verifies that env files, private keys, mnemonics, and seed files are excluded while
// keeping the public receipt-signing key (keys/receipt-signing-public.json) included.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lines = readFileSync(path.join(ROOT, ".dockerignore"), "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l.length > 0 && !l.startsWith("#"));

const requiredRules = [
  "**/.env",
  "**/.env.*",
  "keys/*",
  "!keys/receipt-signing-public.json",
  "**/*.skey",
  "**/*.key",
  "**/*.pem",
  "**/mnemonic*",
];

let failed = false;
for (const rule of requiredRules) {
  const present = lines.includes(rule);
  console.log(`${present ? "[PASS]" : "[FAIL]"} .dockerignore contains rule: ${rule}`);
  if (!present) failed = true;
}

if (failed) process.exit(1);
console.log("VERIFIED: .dockerignore includes all required secret-exclusion rules (D63/D70).");

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateI2SampleFixture } from "./validate-i2-sample.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REAL_SAMPLE = readFileSync(path.join(ROOT, "docs", "evidence", "samples", "I2-sample-interview.md"), "utf8");

function makeTmpRepo(sampleText = REAL_SAMPLE, officialLogText = "| 1 | | | | | | | | |\n") {
  const dir = mkdtempSync(path.join(os.tmpdir(), "seyvixa-i2-sample-"));
  mkdirSync(path.join(dir, "docs", "evidence", "samples"), { recursive: true });
  writeFileSync(path.join(dir, "docs", "evidence", "samples", "I2-sample-interview.md"), sampleText);
  writeFileSync(path.join(dir, "docs", "evidence", "interview-log.md"), officialLogText);
  return dir;
}

test("passes on the real repository I2 synthetic sample fixture", () => {
  const res = validateI2SampleFixture();
  assert.equal(res.ok, true, `Unexpected issues: ${res.issues.join("; ")}`);
});

test("fails if synthetic warning banner is missing", () => {
  const dir = makeTmpRepo(REAL_SAMPLE.replace(/^[^\n]+\n/, "# No Banner\n"));
  try {
    const res = validateI2SampleFixture(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((i) => i.includes("synthetic sample warning banner")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails if questions are out of order or missing", () => {
  const swapped = REAL_SAMPLE.replace("**Q2.", "**Q99.").replace("**Q3.", "**Q2.").replace("**Q99.", "**Q3.");
  const dir = makeTmpRepo(swapped);
  try {
    const res = validateI2SampleFixture(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((i) => i.includes("out of order")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails if consent is falsely represented as granted", () => {
  const fakeConsent = REAL_SAMPLE.replace("Not applicable — synthetic sample", "Yes");
  const dir = makeTmpRepo(fakeConsent);
  try {
    const res = validateI2SampleFixture(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((i) => i.includes("Permission for Notes")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails if synthetic sample enters the official interview-log.md table", () => {
  const contaminatedLog = "| 1 | Owner, 10-room guesthouse | Phone calls | Duplicates | not given | not given | Yes | Yes | not given |\n";
  const dir = makeTmpRepo(REAL_SAMPLE, contaminatedLog);
  try {
    const res = validateI2SampleFixture(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((i) => i.includes("official") || i.includes("interview-log.md")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applyInterviewSubmission, validateGenuineInterviewSubmission } from "./submit-interview.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeValidRecord(overrides = {}) {
  return {
    task_id: "I2",
    date: "2026-12-11",
    role: "Owner",
    business_type: "14-room boutique hotel",
    notes_permission: true,
    quote_permission: false,
    q1: "Calls regular distributors and compares prices on WhatsApp.",
    q2: "Owner approves orders over LKR 20,000.",
    q3: "Staff accidentally placed two linen orders in one week.",
    q4: "Staff payroll and bank login details.",
    q5: "Yes, if owner approval is always required before payment.",
    q6: "Quotations, approval record, and bank transfer confirmation.",
    q7: "LKR 15,000, took 2 days to resolve.",
    q8: "not given",
    q9: "Yes, same limits for staff and AI; AI spending without approval worries me most.",
    incident_cost_lkr: "LKR 15,000 (2 days)",
    willingness_to_pay_lkr: "not given",
    quote: "not given",
    ...overrides,
  };
}

function makeTempRepo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "seyvixa-submit-int-"));
  mkdirSync(path.join(dir, "docs", "evidence"), { recursive: true });
  mkdirSync(path.join(dir, "apps", "web", "app"), { recursive: true });
  for (const rel of [
    "docs/evidence/interview-log.md",
    "docs/evidence/interview-log.sample.md",
    "docs/evidence/sme-discovery-summary.md",
    "docs/evidence/sme-discovery-summary.sample.md",
    "README.md",
    "docs/pitch-deck-script.md",
  ]) {
    writeFileSync(path.join(dir, rel), readFileSync(path.join(ROOT, rel), "utf8"));
  }
  return dir;
}

test("dry-run validates a genuine consented submission without modifying interview-log.md", () => {
  const dir = makeTempRepo();
  try {
    const before = readFileSync(path.join(dir, "docs", "evidence", "interview-log.md"), "utf8");
    const res = applyInterviewSubmission(makeValidRecord(), { rootDir: dir, write: false });
    assert.equal(res.ok, true);
    assert.equal(res.dryRun, true);
    assert.equal(res.rowNumber, 1);
    assert.equal(readFileSync(path.join(dir, "docs", "evidence", "interview-log.md"), "utf8"), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("write mode records an anonymised row, updates genuine count, and passes official validator", () => {
  const dir = makeTempRepo();
  try {
    const res = applyInterviewSubmission(makeValidRecord(), { rootDir: dir, write: true });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.genuineCount, 1);
    const after = readFileSync(path.join(dir, "docs", "evidence", "interview-log.md"), "utf8");
    assert.match(after, /\*\*Genuine interviews logged: 1\*\*/);
    assert.match(after, /\| 1 \| Owner, 14-room boutique hotel \|/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses submission without explicit notes_permission", () => {
  const res = validateGenuineInterviewSubmission(makeValidRecord({ notes_permission: false }));
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes("notes_permission")));
});

test("refuses non-empty quote when quote_permission is false", () => {
  const res = validateGenuineInterviewSubmission(
    makeValidRecord({ quote_permission: false, quote: "I want strict approval rules." }),
  );
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes("Quote consent required")));
});

test("refuses D23 PII leaks (email, Sri Lankan phone, NIC, or forbidden PII keys)", () => {
  const res = validateGenuineInterviewSubmission(
    makeValidRecord({
      name: "John Doe",
      q1: "Email me at owner@hotel.lk or call +94 77 123 4567 (NIC 901234567V).",
    }),
  );
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('forbidden PII field "name"')));
  assert.ok(res.errors.some((e) => e.includes("email address")));
  assert.ok(res.errors.some((e) => e.includes("phone number")));
  assert.ok(res.errors.some((e) => e.includes("national ID")));
});

test("refuses missing official questions", () => {
  const res = validateGenuineInterviewSubmission(makeValidRecord({ q6: "" }));
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes("Question q6")));
});

test("blocks synthetic sample markers from entering official log", () => {
  const res = validateGenuineInterviewSubmission(
    makeValidRecord({ q1: "SYNTHETIC SAMPLE DATA — NOT A REAL INTERVIEW." }),
  );
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes("Contamination blocked")));
});

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { validateInterviewEvidence } from "./validate-interview-evidence.mjs";

const BANNER = "⚠ SAMPLE / SIMULATED DATA — NOT A REAL INTERVIEW. Do not cite as customer evidence.";

function makeFixtureRepo(overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "seyvixa-interview-val-"));
  mkdirSync(path.join(dir, "docs", "evidence"), { recursive: true });
  mkdirSync(path.join(dir, "apps", "web", "app"), { recursive: true });

  const sampleEntries = Array.from({ length: 8 }, (_, i) =>
    `### Sample Entry S0${i + 1} — Owner, Small Hotel\n${BANNER}\n- Q1: Manual WhatsApp quotes.`,
  ).join("\n\n");

  writeFileSync(
    path.join(dir, "docs", "evidence", "interview-log.md"),
    overrides.realLog ?? "# Log\n| 1 | | | | | | | | |\n\n**Genuine interviews logged: 0**\n",
  );
  writeFileSync(
    path.join(dir, "docs", "evidence", "sme-discovery-summary.md"),
    overrides.realSummary ?? "# Summary\n> NO GENUINE INTERVIEWS COMPLETED YET (`0`)\n",
  );
  writeFileSync(
    path.join(dir, "docs", "evidence", "interview-log.sample.md"),
    overrides.sampleLog ?? `${BANNER}\n\n${sampleEntries}\n`,
  );
  writeFileSync(
    path.join(dir, "docs", "evidence", "sme-discovery-summary.sample.md"),
    overrides.sampleSummary ?? `${BANNER}\n\n# Simulated Summary\n`,
  );
  writeFileSync(path.join(dir, "README.md"), overrides.readme ?? "# SEYVIXA\nReal SME interviews pending.\n");
  writeFileSync(path.join(dir, "docs", "pitch-deck-script.md"), overrides.pitch ?? "# Pitch\nReal SME interviews pending.\n");
  return dir;
}

test("passes on the real repository", () => {
  const res = validateInterviewEvidence();
  assert.equal(res.ok, true, `Unexpected issues: ${res.issues.join("; ")}`);
  assert.equal(res.genuineCount, 0);
});

test("fails when a sample file is missing the required banner", () => {
  const dir = makeFixtureRepo({ sampleSummary: "# Missing banner\n" });
  try {
    const res = validateInterviewEvidence(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((m) => m.includes("must start with exact sample banner")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails when README claims interviews conducted while genuine count is 0", () => {
  const dir = makeFixtureRepo({ readme: "# SEYVIXA\nWe interviewed 8 hotel owners.\n" });
  try {
    const res = validateInterviewEvidence(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((m) => m.includes("Honesty overclaim")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fails when sample data contains PII (email or Sri Lankan phone)", () => {
  const dir = makeFixtureRepo({ sampleSummary: `${BANNER}\nContact: test@example.com +94 77 123 4567\n` });
  try {
    const res = validateInterviewEvidence(dir);
    assert.equal(res.ok, false);
    assert.ok(res.issues.some((m) => m.includes("D23 PII violation (email)")));
    assert.ok(res.issues.some((m) => m.includes("D23 PII violation (phone)")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

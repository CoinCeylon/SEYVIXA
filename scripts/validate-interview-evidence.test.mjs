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

function failsWith(extra, setup) {
  const dir = makeFixtureRepo(extra);
  try {
    setup?.(dir);
    const res = validateInterviewEvidence(dir);
    assert.equal(res.ok, false, "expected the validator to fail");
    assert.ok(res.issues.some((m) => m.includes("Honesty overclaim")), res.issues.join("; "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("fails on an unsupported validation claim in STATUS.md", () => {
  failsWith({}, (dir) => writeFileSync(path.join(dir, "STATUS.md"), "# Status\nCustomer validation complete.\n"));
});

test("fails on an unsupported claim in any docs/** markdown file", () => {
  failsWith({}, (dir) => {
    mkdirSync(path.join(dir, "docs", "architecture"), { recursive: true });
    writeFileSync(path.join(dir, "docs", "architecture", "x.md"), "Hotel owners told us they would pay.\n");
  });
});

test("the word 'pending' on the same line does not excuse a claim", () => {
  failsWith({ readme: "# SEYVIXA\nWe interviewed 8 hotel owners (write-up pending).\n" });
});

test("fails on a percentage-of-SMEs claim and on a 'validated by SMEs' claim", () => {
  failsWith({ pitch: "# Pitch\n80% of SMEs want this.\n" });
  failsWith({ pitch: "# Pitch\nValidated by hotel owners.\n" });
});

test("fails on a claim in a web component outside apps/web/app", () => {
  failsWith({}, (dir) => {
    mkdirSync(path.join(dir, "apps", "web", "components"), { recursive: true });
    writeFileSync(path.join(dir, "apps", "web", "components", "Hero.tsx"), 'export const t = "Interviews conducted with 12 SMEs";\n');
  });
});

test("sample and simulated files are not scanned for overclaims (they are banner-checked instead)", () => {
  const dir = makeFixtureRepo();
  try {
    mkdirSync(path.join(dir, "docs", "evidence", "simulated-interviews"), { recursive: true });
    writeFileSync(path.join(dir, "docs", "evidence", "simulated-interviews", "a.md"), "We interviewed 8 owners.\n");
    assert.equal(validateInterviewEvidence(dir).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a genuine row in the log makes the zero-count guards inactive and is reported with its count", () => {
  const dir = makeFixtureRepo({ realLog: "# Log\n| 1 | Owner, small hotel | WhatsApp | x | not given | not given | yes | yes | |\n" });
  try {
    const res = validateInterviewEvidence(dir);
    assert.equal(res.genuineCount, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

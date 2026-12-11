// Workstream 3 — Standalone Verifier Tests (valid, tampered, replayed, truncated, --json mode)
// Runs with ZERO dependency on SEYVIXA's API server or PostgreSQL database.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseCliArgs, runCli } from "../src/cli.ts";
import { verifyReceipt } from "../src/verify.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, "../fixtures");
const VALID_FINGERPRINT = "3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba";

describe("WS3 — Standalone Verifier CLI & Tamper Fixtures", () => {
  it("parses --json flag and continues to reject --public-key (zero key-injection surface)", () => {
    const ok = parseCliArgs([
      "--receipt",
      "receipt.json",
      "--trusted-fingerprint",
      VALID_FINGERPRINT,
      "--json",
    ]);
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.args.jsonOutput, true);

    const bad = parseCliArgs([
      "--receipt",
      "receipt.json",
      "--trusted-fingerprint",
      VALID_FINGERPRINT,
      "--public-key",
      "evil.json",
    ]);
    assert.equal(bad.ok, false);
  });

  it("rejects truncated JSON receipt files cleanly with exit code 1 in --json mode", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "seyvixa-ws3-"));
    try {
      const truncatedPath = path.join(tmpDir, "truncated.json");
      writeFileSync(truncatedPath, '{"schema_version":"receipt.v0","receipt_id":"abc', "utf8");

      const lines: string[] = [];
      const origLog = console.log;
      console.log = (msg?: unknown) => lines.push(String(msg ?? ""));
      let exitCode: number;
      try {
        exitCode = await runCli([
          "--receipt",
          truncatedPath,
          "--trusted-fingerprint",
          VALID_FINGERPRINT,
          "--json",
        ]);
      } finally {
        console.log = origLog;
      }

      assert.equal(exitCode, 1);
      const parsed = JSON.parse(lines.join("\n"));
      assert.equal(parsed.verdict, "REJECTED");
      assert.equal(parsed.exit_code, 1);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects tampered and replayed/mismatched receipts deterministically without API or DB", async () => {
    const fixture = JSON.parse(
      readFileSync(path.join(FIXTURES_DIR, "simulated-receipt-full.json"), "utf8"),
    ) as Record<string, unknown>;
    const pubKeyDoc = JSON.parse(
      readFileSync(path.join(FIXTURES_DIR, "simulated-demo-public-key.json"), "utf8"),
    ) as { fingerprint: string };

    // Tampered amount
    const tampered = structuredClone(fixture) as { approved_action: { total_lkr: string } };
    tampered.approved_action.total_lkr = "999999.00";
    const tamperReport = await verifyReceipt(tampered, pubKeyDoc.fingerprint, { publicKeyDoc: pubKeyDoc });
    assert.equal(tamperReport.verdict, "REJECTED");
    assert.equal(tamperReport.checks[0]?.status, "fail");

    // Replayed/swapped procurement_id breaks Ed25519 signature immediately at Check 1
    const replayed = structuredClone(fixture) as { procurement_id: string };
    replayed.procurement_id = "99999999-9999-4999-8999-999999999999";
    const replayReport = await verifyReceipt(replayed, pubKeyDoc.fingerprint, { publicKeyDoc: pubKeyDoc });
    assert.equal(replayReport.verdict, "REJECTED");
    assert.equal(replayReport.checks[0]?.status, "fail");
  });
});

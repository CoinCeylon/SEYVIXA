import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateAudit } from "./audit-gate.mjs";

const NOW = new Date("2026-12-13T00:00:00Z");
const adv = (sev, ghsa = "GHSA-aaaa-bbbb-cccc") => ({ advisories: { 1: { severity: sev, module_name: "m", github_advisory_id: ghsa, title: "t" } } });
const allow = (id, expires = "2026-12-20T00:00:00Z", reason = "why") => [{ id, reason, expires }];

describe("audit gate", () => {
  it("fails on an un-allowlisted high or critical advisory", () => {
    assert.equal(evaluateAudit(adv("high"), [], NOW).ok, false);
    assert.equal(evaluateAudit(adv("critical"), [], NOW).ok, false);
  });
  it("ignores moderate and low", () => {
    assert.equal(evaluateAudit(adv("moderate"), [], NOW).ok, true);
    assert.equal(evaluateAudit(adv("low"), [], NOW).ok, true);
  });
  it("passes an allowlisted high advisory before expiry and fails after", () => {
    assert.equal(evaluateAudit(adv("high"), allow("GHSA-aaaa-bbbb-cccc"), NOW).ok, true);
    assert.equal(evaluateAudit(adv("high"), allow("GHSA-aaaa-bbbb-cccc", "2026-12-12T00:00:00Z"), NOW).ok, false);
  });
  it("a NEW high advisory is not covered by an allowlist for another id", () => {
    assert.equal(evaluateAudit(adv("high", "GHSA-new-new-new"), allow("GHSA-aaaa-bbbb-cccc"), NOW).ok, false);
  });
  it("malformed allowlist entries and unparseable audit output fail closed", () => {
    assert.equal(evaluateAudit(adv("moderate"), [{ id: "x" }], NOW).ok, false);
    assert.equal(evaluateAudit(adv("moderate"), allow("x", "not-a-date"), NOW).ok, false);
    assert.equal(evaluateAudit({}, [], NOW).ok, false);
    assert.equal(evaluateAudit(null, [], NOW).ok, false);
  });
});

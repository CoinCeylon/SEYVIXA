import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FINANCE_AGENT_ID } from "@seyvixa/agents/types";
import { selectReserveGrant } from "./reserve-grant.ts";

const grant = (agent_id: string, scopes: string[], revoked: string | null = null) =>
  ({ agent_id, scopes, revoked_at: revoked }) as never;

describe("selectReserveGrant", () => {
  it("never uses a grant without budget:reserve (old fallback removed)", () => {
    const r = selectReserveGrant([grant("a1", ["quote:read", "proposal:prepare"])]);
    assert.equal(r.grant, null);
    assert.equal(r.identity, "none");
  });
  it("ignores revoked grants", () => {
    assert.equal(selectReserveGrant([grant("a1", ["budget:reserve"], "2026-01-01")]).identity, "none");
  });
  it("prefers the Finance Agent's own grant", () => {
    const r = selectReserveGrant([grant("a1", ["budget:reserve"]), grant(FINANCE_AGENT_ID, ["budget:reserve"])]);
    assert.equal(r.identity, "finance_agent");
    assert.equal(r.grant!.agent_id, FINANCE_AGENT_ID);
  });
  it("labels another scoped holder honestly", () => {
    assert.equal(selectReserveGrant([grant("a1", ["budget:reserve"])]).identity, "other_grant_holder");
  });
});

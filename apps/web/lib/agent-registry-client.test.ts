// apps/web/lib/agent-registry-client.test.ts
// Unit & source-invariant tests for the SEYVIXA AI Agent Registry & Control Plane frontend integration.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import {
  AgentRegistryApiError,
  getAgentPermissions,
  listRegisteredAgents,
  reactivateRegisteredAgent,
  registerAgent,
  revokeRegisteredAgent,
  setAgentPermissions,
  suspendRegisteredAgent,
  type RegisteredAgent,
} from "./agent-registry-client.ts";

const SAMPLE_AGENT: RegisteredAgent = {
  id: "90000000-0000-4000-8000-000000000001",
  owner_id: "10000000-0000-4000-8000-000000000001",
  name: "Claude Commerce Assistant",
  provider: "anthropic",
  provider_verified: false,
  agent_type: "commerce",
  description: "Scoped supplier research assistant",
  status: "ACTIVE",
  credential_ref: "cred_a1b2c3d4e5f6",
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
  last_activity_at: null,
  revoked_at: null,
};

function makeFetch(
  status: number,
  body: unknown,
  onCall?: (url: string, init?: RequestInit) => void,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    onCall?.(String(input), init);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

describe("Agent Registry Frontend Client (PR #216 integration)", () => {
  test("listRegisteredAgents sends credentials: include and parses agent list", async () => {
    let seenUrl = "";
    let seenCreds: RequestCredentials | undefined;
    const agents = await listRegisteredAgents({
      baseUrl: "http://127.0.0.1:4000",
      fetchImpl: makeFetch(200, { agents: [SAMPLE_AGENT] }, (url, init) => {
        seenUrl = url;
        seenCreds = init?.credentials;
      }),
    });
    assert.equal(seenUrl, "http://127.0.0.1:4000/api/agents");
    assert.equal(seenCreds, "include");
    assert.equal(agents.length, 1);
    assert.equal(agents[0]!.provider_verified, false);
  });

  test("registerAgent returns one-time token and trace_id on 201", async () => {
    const res = await registerAgent(
      { name: "Claude Commerce Assistant", provider: "anthropic", agent_type: "commerce" },
      {
        fetchImpl: makeFetch(201, {
          agent: SAMPLE_AGENT,
          credential_token: "test-one-time-token-not-real",
          trace_id: "trc_0123456789abcdef01234567",
        }),
      },
    );
    assert.equal(res.agent.id, SAMPLE_AGENT.id);
    assert.equal(res.credential_token, "test-one-time-token-not-real");
    assert.match(res.trace_id, /^trc_/);
  });

  test("setAgentPermissions surfaces 400 INVALID_SCOPES problems cleanly", async () => {
    await assert.rejects(
      () =>
        setAgentPermissions(
          SAMPLE_AGENT.id,
          { scopes: ["file:read", "resource:payroll.csv"], spend_limit: "1000.00", expires_at: "2027-01-01T00:00:00Z" },
          {
            fetchImpl: makeFetch(400, {
              error: "INVALID_SCOPES",
              message: "Permission scopes failed validation",
              problems: ["payroll.csv is protected"],
            }),
          },
        ),
      (err: unknown) => {
        assert.ok(err instanceof AgentRegistryApiError);
        assert.equal(err.status, 400);
        assert.equal(err.code, "INVALID_SCOPES");
        assert.deepEqual(err.problems, ["payroll.csv is protected"]);
        return true;
      },
    );
  });

  test("lifecycle transitions (suspend, reactivate, revoke) and getAgentPermissions hit exact endpoints", async () => {
    const urls: string[] = [];
    const spyFetch = (body: unknown) =>
      makeFetch(200, body, (url) => {
        urls.push(url);
      });

    await suspendRegisteredAgent(SAMPLE_AGENT.id, "testing", {
      fetchImpl: spyFetch({ agent: { ...SAMPLE_AGENT, status: "SUSPENDED" }, revoked_grants: 0, trace_id: "trc_1" }),
    });
    await reactivateRegisteredAgent(SAMPLE_AGENT.id, "cleared", {
      fetchImpl: spyFetch({ agent: SAMPLE_AGENT, revoked_grants: 0, trace_id: "trc_2" }),
    });
    await revokeRegisteredAgent(SAMPLE_AGENT.id, "kill switch", {
      fetchImpl: spyFetch({ agent: { ...SAMPLE_AGENT, status: "REVOKED" }, revoked_grants: 1, trace_id: "trc_3" }),
    });
    await getAgentPermissions(SAMPLE_AGENT.id, {
      fetchImpl: spyFetch({ agent_id: SAMPLE_AGENT.id, active_grant: null, history: [] }),
    });

    assert.deepEqual(urls, [
      `/api/agents/${SAMPLE_AGENT.id}/suspend`,
      `/api/agents/${SAMPLE_AGENT.id}/reactivate`,
      `/api/agents/${SAMPLE_AGENT.id}/revoke`,
      `/api/agents/${SAMPLE_AGENT.id}/permissions`,
    ]);
  });

  test("AgentControlPlanePanel preserves security invariants (no browser storage of tokens, honest provider label, revoke confirmation)", () => {
    const src = readFileSync(new URL("../app/components/AgentControlPlanePanel.tsx", import.meta.url), "utf8");
    assert.ok(src.includes("Unverified Provider"), "must honestly label unverified providers");
    assert.ok(src.includes("PERMANENTLY REVOKE"), "must require explicit confirmation before irreversible revoke");
    assert.ok(src.includes("payroll.csv"), "must remind owners payroll.csv is gateway-blocked");
    assert.equal(src.includes("localStorage"), false, "must never persist agent tokens in localStorage");
    assert.equal(src.includes("sessionStorage"), false, "must never persist agent tokens in sessionStorage");
  });
});

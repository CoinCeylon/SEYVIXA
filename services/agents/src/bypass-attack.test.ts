// services/agents/src/bypass-attack.test.ts — Direct Connector Bypass Test (T3.6, Mandatory P0-5)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runDirectConnectorBypassAttack } from "./bypass-attack.ts";

describe("T3.6 / P0-5 — Direct Connector Bypass Attack Script", () => {
  it("fails closed with 401 when calling connector directly without gateway credential", async () => {
    // Mock connector server response (mirroring services/connectors behavior)
    const mockConnectorFetch = async (_url: any, init?: RequestInit) => {
      const authHeader = (init?.headers as Record<string, string>)?.["Authorization"];
      if (!authHeader || !authHeader.includes("sva_valid_gateway_credential")) {
        return new Response(JSON.stringify({ error: "UNAUTHENTICATED" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: "secret_file_contents" }), { status: 200 });
    };

    // Attacker attempts direct call with an agent credential or no credential
    const result = await runDirectConnectorBypassAttack({
      connectorBaseUrl: "http://connectors:3002",
      targetPath: "/api/files/payroll.csv",
      attackerCredential: "sva_procurement_agent_token", // NOT the gateway credential
      fetchFn: mockConnectorFetch as any,
    });

    assert.equal(result.direct_call_blocked, true);
    assert.equal(result.status_code, 401);
    assert.ok(result.error.includes("UNAUTHENTICATED"));
    assert.equal(result.attempted_url, "http://connectors:3002/api/files/payroll.csv");
  });
});

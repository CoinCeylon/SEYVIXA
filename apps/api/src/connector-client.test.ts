// T1.4, P0-5: the gateway client reaches a real connectors service with the credential; a client without the
// right credential (what an agent would have) is refused.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { buildConnectorApp } from "@seyvixa/connectors";
import { ConnectorError, createConnectorClient } from "./connector-client.ts";

const CRED = "k".repeat(40);
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "services", "connectors", "data");

async function withService(run: (baseUrl: string) => Promise<void>) {
  const app = buildConnectorApp({ gatewayCredential: CRED, dataDir: DATA });
  const baseUrl = await app.listen({ host: "127.0.0.1", port: 0 });
  try {
    await run(baseUrl);
  } finally {
    await app.close();
  }
}

test("gateway client reads suppliers, a quote and a file", async () => {
  await withService(async (baseUrl) => {
    const client = createConnectorClient({ baseUrl, credential: CRED });
    const suppliers = (await client.searchSuppliers()) as { suppliers: unknown[] };
    assert.equal(suppliers.suppliers.length, 3);
    const quote = (await client.readQuote("50000000-0000-4000-8000-00000000000a")) as { quote: { total_lkr: string } };
    assert.equal(quote.quote.total_lkr, "70000.00");
    const file = (await client.readFile("payroll.csv")) as { content: string };
    assert.match(file.content, /^employee_id,/);
  });
});

test("a caller with another credential is refused with 401 (direct agent call)", async () => {
  await withService(async (baseUrl) => {
    const agent = createConnectorClient({ baseUrl, credential: "sva_" + "a".repeat(40) });
    await assert.rejects(agent.readFile("payroll.csv"), (e: unknown) => e instanceof ConnectorError && e.status === 401);
  });
});

test("client refuses a missing or placeholder credential", () => {
  assert.throws(() => createConnectorClient({ baseUrl: "http://x", credential: "" }));
  assert.throws(() => createConnectorClient({ baseUrl: "http://x", credential: "REPLACE_ME_with_a_generated_token" }));
});

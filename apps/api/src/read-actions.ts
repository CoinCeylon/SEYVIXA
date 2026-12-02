// BC (D51 option A, Blueprint 6.2 "No bypass"): the executors of the three read actions. They run only inside
// execute, after the ticket and the revalidation, and they call the connectors through the gateway's own client, the
// only holder of the connector credential. The connector argument comes from the stored payload, never from the
// request. Reads have no side effect, so any failure (a connector status, a timeout, a bad payload) is FAILED: the
// agent can evaluate again. The result is supplier content: it is returned to the caller as data and never stored,
// logged or interpreted here. Nothing here logs.
import { readActionPayloadSchema, type ReadActionPayload } from "@seyvixa/shared";
import type { ConnectorClient } from "./connector-client.ts";
import type { Executor, Executors } from "./execute.ts";

const QUOTE_RESOURCE_PREFIX = "quotes/";

function readExecutor(
  tool: ReadActionPayload["tool"],
  call: (payload: ReadActionPayload) => Promise<unknown>,
): Executor {
  return async ({ action }) => {
    try {
      const parsed = readActionPayloadSchema.safeParse(JSON.parse(action.canonical_payload));
      if (!parsed.success || parsed.data.tool !== tool || action.action_type !== tool) {
        return { outcome: "FAILED", error: "READ_PAYLOAD_INVALID" };
      }
      return { outcome: "SUCCEEDED", data: await call(parsed.data) };
    } catch {
      // A fixed code: the error text of a connector could carry supplier content.
      return { outcome: "FAILED", error: "CONNECTOR_ERROR" };
    }
  };
}

export function createReadExecutors(connectors: ConnectorClient): Executors {
  return {
    SUPPLIER_SEARCH: readExecutor("SUPPLIER_SEARCH", (payload) => {
      if (payload.resource === "sourcex/search") {
        if (!payload.query || typeof connectors.sourcexSearch !== "function") {
          throw new Error("SOURCEX_SEARCH_UNAVAILABLE");
        }
        return connectors.sourcexSearch(payload.query);
      }
      if (payload.resource === "sourcex/fetch") {
        if (!payload.url || typeof connectors.sourcexFetch !== "function") {
          throw new Error("SOURCEX_FETCH_UNAVAILABLE");
        }
        return connectors.sourcexFetch(payload.url);
      }
      return connectors.searchSuppliers();
    }),
    QUOTE_READ: readExecutor("QUOTE_READ", (payload) =>
      connectors.readQuote(payload.resource.slice(QUOTE_RESOURCE_PREFIX.length)),
    ),
    FILE_READ: readExecutor("FILE_READ", (payload) => connectors.readFile(payload.resource)),
  };
}

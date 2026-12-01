// Regression tests for A4: 256 KiB streaming response cap in apps/api/src/connector-client.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ConnectorError,
  ConnectorPayloadTooLargeError,
  DEFAULT_MAX_CONNECTOR_RESPONSE_BYTES,
  createConnectorClient,
} from "./connector-client.ts";

describe("A4 — ConnectorClient streaming 256 KiB response cap", () => {
  const validCredential = "gateway_connector_secret_0123456789abcdef";

  it("defaults to 256 KiB and accepts valid JSON responses at or below the cap", async () => {
    assert.equal(DEFAULT_MAX_CONNECTOR_RESPONSE_BYTES, 262_144);
    const payload = JSON.stringify({ suppliers: [{ id: "sup-a", name: "Supplier A" }] });
    const client = createConnectorClient({
      baseUrl: "http://connectors:4100",
      credential: validCredential,
      fetchFn: async () =>
        new Response(payload, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

    const data = (await client.searchSuppliers()) as { suppliers: Array<{ id: string }> };
    assert.equal(data.suppliers[0]?.id, "sup-a");
  });

  it("fails early when Content-Length header exceeds the byte cap", async () => {
    let streamCancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        streamCancelled = true;
      },
    });
    const client = createConnectorClient({
      baseUrl: "http://connectors:4100",
      credential: validCredential,
      maxResponseBytes: 1024,
      fetchFn: async () =>
        new Response(stream, {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-length": "2048",
          },
        }),
    });

    await assert.rejects(
      () => client.searchSuppliers(),
      (err: unknown) =>
        err instanceof ConnectorPayloadTooLargeError &&
        err.status === 413 &&
        err.code === "RESPONSE_TOO_LARGE" &&
        err.maxBytes === 1024,
    );
    assert.equal(streamCancelled, true);
  });

  it("aborts mid-stream without buffering the full payload when chunked body exceeds the cap", async () => {
    let chunksProduced = 0;
    let streamCancelled = false;
    const chunk = new Uint8Array(64 * 1024).fill(97); // 64 KiB of 'a'
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksProduced += 1;
        controller.enqueue(chunk);
        if (chunksProduced >= 20) controller.close();
      },
      cancel() {
        streamCancelled = true;
      },
    });

    const client = createConnectorClient({
      baseUrl: "http://connectors:4100",
      credential: validCredential,
      // Default 256 KiB cap: 4 chunks = 256 KiB, 5th chunk = 320 KiB -> abort!
      fetchFn: async () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

    await assert.rejects(
      () => client.readFile("quotes/large.json"),
      (err: unknown) => err instanceof ConnectorPayloadTooLargeError && err.status === 413,
    );
    assert.equal(streamCancelled, true);
    assert.ok(chunksProduced <= 6, `Expected stream abort around 5 chunks, got ${chunksProduced}`);
  });

  it("rejects malformed JSON with ConnectorError(502)", async () => {
    const client = createConnectorClient({
      baseUrl: "http://connectors:4100",
      credential: validCredential,
      fetchFn: async () =>
        new Response("{not-valid-json", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });

    await assert.rejects(
      () => client.readQuote("50000000-0000-4000-8000-00000000000a"),
      (err: unknown) => err instanceof ConnectorError && err.status === 502 && err.code === "INVALID_JSON",
    );
  });
});

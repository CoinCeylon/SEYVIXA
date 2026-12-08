// T1.4, Blueprint 6.2 ("No bypass"): the gateway's client for the protected connectors. The gateway is the only
// holder of the connector credential. T1.3 (execute) calls this after the policy check and the ticket.
// Nothing here decides policy. Read-only calls are safe to repeat (Blueprint 6.2).
// A4: enforces a hard streaming response-body cap (default 256 KiB) so untrusted/malformed connector payloads
// cannot exhaust gateway memory.

export const DEFAULT_MAX_CONNECTOR_RESPONSE_BYTES = 256 * 1024; // 256 KiB

export type ConnectorClientOptions = {
  baseUrl: string;
  credential: string;
  fetchFn?: typeof fetch;
  maxResponseBytes?: number;
};

export class ConnectorError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message?: string, code?: string) {
    super(message ?? `connector call failed with status ${status}`);
    this.name = "ConnectorError";
    this.status = status;
    this.code = code;
  }
}

export class ConnectorPayloadTooLargeError extends ConnectorError {
  readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(413, `connector response exceeded ${maxBytes} byte limit`, "RESPONSE_TOO_LARGE");
    this.name = "ConnectorPayloadTooLargeError";
    this.maxBytes = maxBytes;
  }
}

export type ConnectorClient = {
  searchSuppliers(): Promise<unknown>;
  readQuote(supplierId: string): Promise<unknown>;
  readFile(path: string): Promise<unknown>;
  sourcexSearch?(query: string): Promise<unknown>;
  sourcexFetch?(url: string): Promise<unknown>;
};

async function readJsonWithByteLimit(res: Response, maxBytes: number): Promise<unknown> {
  // 1. Fail early if Content-Length header already exceeds the cap.
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await res.body?.cancel?.().catch(() => {});
      throw new ConnectorPayloadTooLargeError(maxBytes);
    }
  }

  // 2. Stream-enforce the byte cap chunk-by-chunk so oversize responses are aborted mid-flight.
  let combined: Uint8Array;
  if (res.body !== null && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value === undefined) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new ConnectorPayloadTooLargeError(maxBytes);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buffer = new Uint8Array(await res.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new ConnectorPayloadTooLargeError(maxBytes);
    }
    combined = buffer;
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(combined);
    return JSON.parse(text);
  } catch {
    throw new ConnectorError(502, "connector returned invalid UTF-8 or malformed JSON", "INVALID_JSON");
  }
}

export function createConnectorClient(options: ConnectorClientOptions): ConnectorClient {
  if (options.credential === "" || options.credential.startsWith("REPLACE_ME")) {
    throw new Error("connector credential is missing or still a placeholder");
  }
  const maxBytes = options.maxResponseBytes ?? DEFAULT_MAX_CONNECTOR_RESPONSE_BYTES;
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new Error("maxResponseBytes must be a positive integer");
  }
  const doFetch = options.fetchFn ?? fetch;
  async function call(route: string, body: Record<string, unknown>): Promise<unknown> {
    const res = await doFetch(`${options.baseUrl}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.credential}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let safeCode: string | undefined;
      try {
        const errJson = (await res.json()) as { error?: unknown } | null;
        if (typeof errJson?.error === "string" && /^[A-Z0-9_]{3,64}$/.test(errJson.error)) {
          safeCode = errJson.error;
        }
      } catch {
        await res.body?.cancel?.().catch(() => {});
      }
      throw new ConnectorError(res.status, undefined, safeCode);
    }
    return readJsonWithByteLimit(res, maxBytes);
  }
  return {
    searchSuppliers: () => call("/connector/suppliers/search", {}),
    readQuote: (supplierId) => call("/connector/quotes/read", { supplier_id: supplierId }),
    readFile: (path) => call("/connector/files/read", { path }),
    sourcexSearch: (query) => call("/connector/sourcex/search", { query }),
    sourcexFetch: (url) => call("/connector/sourcex/fetch", { url }),
  };
}

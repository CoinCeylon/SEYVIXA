// T1.4, Blueprint 6.2 ("No bypass"): the gateway's client for the protected connectors. The gateway is the only
// holder of the connector credential. T1.3 (execute) will call this after the policy check and the ticket.
// Nothing here decides policy. Read-only calls are safe to repeat (Blueprint 6.2).
export type ConnectorClientOptions = {
  baseUrl: string;
  credential: string;
  fetchFn?: typeof fetch;
};

export class ConnectorError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`connector call failed with status ${status}`);
    this.name = "ConnectorError";
    this.status = status;
  }
}

export type ConnectorClient = {
  searchSuppliers(): Promise<unknown>;
  readQuote(supplierId: string): Promise<unknown>;
  readFile(path: string): Promise<unknown>;
};

export function createConnectorClient(options: ConnectorClientOptions): ConnectorClient {
  if (options.credential === "" || options.credential.startsWith("REPLACE_ME")) {
    throw new Error("connector credential is missing or still a placeholder");
  }
  const doFetch = options.fetchFn ?? fetch;
  async function call(route: string, body: Record<string, unknown>): Promise<unknown> {
    const res = await doFetch(`${options.baseUrl}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.credential}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new ConnectorError(res.status);
    return res.json();
  }
  return {
    searchSuppliers: () => call("/connector/suppliers/search", {}),
    readQuote: (supplierId) => call("/connector/quotes/read", { supplier_id: supplierId }),
    readFile: (path) => call("/connector/files/read", { path }),
  };
}

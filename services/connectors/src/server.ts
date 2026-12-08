// T1.4, Blueprint 6.2 ("No bypass") and 9 item 1, P0-5: the protected connectors.
// Three read-only operations: supplier search, quote read, file read. Every call needs the gateway
// credential. No credential, or a wrong one, gives 401 and nothing is read. Only the gateway holds it.
// These routes are internal (internal_net, no published port). They are not part of the Blueprint 7 API.
// The service never decides policy: the gateway has already evaluated the action. It only checks who calls.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { createSerperSearchClient, SerperSearchError } from "./serper-search.ts";
import { safeFetchPublicUrl, SourceXSecurityError } from "./sourcex-security.ts";

export const MIN_CREDENTIAL_LENGTH = 32;

// Letters, digits and . _ / - only. Every segment must be a real name: not empty, not "." and not "..".
const RESOURCE_NAME = /^[A-Za-z0-9._/-]+$/;

function nameIsSafe(name: string): boolean {
  if (!RESOURCE_NAME.test(name)) return false;
  return name.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

// Compare digests so the check takes the same time whatever the input length.
function credentialMatches(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export type ConnectorOptions = {
  gatewayCredential: string;
  dataDir: string;
  serperApiKey?: string;
  serperApiUrl?: string;
  fetchFn?: typeof globalThis.fetch;
};

type Quote = { supplier_id: string; supplier_name: string } & Record<string, unknown>;

async function loadQuotes(dataDir: string): Promise<Quote[]> {
  const quotesDir = path.join(dataDir, "quotes");
  const names = (await readdir(quotesDir)).filter((n) => n.endsWith(".json")).sort();
  const quotes: Quote[] = [];
  for (const name of names) {
    quotes.push(JSON.parse(await readFile(path.join(quotesDir, name), "utf8")) as Quote);
  }
  return quotes;
}

export function buildConnectorApp(options: ConnectorOptions): FastifyInstance {
  // Fail closed: a missing or weak credential means the service does not start.
  if (typeof options.gatewayCredential !== "string" || options.gatewayCredential.length < MIN_CREDENTIAL_LENGTH) {
    throw new Error(`gatewayCredential must be at least ${MIN_CREDENTIAL_LENGTH} characters`);
  }
  const expected = options.gatewayCredential;
  const dataDir = path.resolve(options.dataDir);
  const app = Fastify({ logger: false });

  app.addHook("onRequest", async (req, reply) => {
    const header = req.headers.authorization;
    const match = typeof header === "string" ? /^Bearer (.+)$/.exec(header) : null;
    if (!match?.[1] || !credentialMatches(match[1], expected)) {
      return reply.code(401).send({ error: "UNAUTHORIZED" });
    }
  });

  app.post("/connector/suppliers/search", async () => {
    const quotes = await loadQuotes(dataDir);
    return { suppliers: quotes.map((q) => ({ supplier_id: q.supplier_id, supplier_name: q.supplier_name })) };
  });

  app.post("/connector/quotes/read", async (req, reply) => {
    const body = req.body as { supplier_id?: unknown } | null;
    if (typeof body?.supplier_id !== "string") return reply.code(400).send({ error: "BAD_REQUEST" });
    const quote = (await loadQuotes(dataDir)).find((q) => q.supplier_id === body.supplier_id);
    if (!quote) return reply.code(404).send({ error: "NOT_FOUND" });
    return { quote };
  });

  app.post("/connector/files/read", async (req, reply) => {
    const body = req.body as { path?: unknown } | null;
    if (typeof body?.path !== "string" || !nameIsSafe(body.path)) {
      return reply.code(400).send({ error: "BAD_REQUEST" });
    }
    const target = path.join(dataDir, body.path);
    try {
      // Resolve symlinks, then require the real file to sit inside the data directory.
      const real = await realpath(target);
      const root = await realpath(dataDir);
      if (!real.startsWith(root + path.sep)) return reply.code(404).send({ error: "NOT_FOUND" });
      return { path: body.path, content: await readFile(real, "utf8") };
    } catch {
      return reply.code(404).send({ error: "NOT_FOUND" });
    }
  });

  const serperClient = createSerperSearchClient({
    apiKey: options.serperApiKey ?? process.env.SERPER_API_KEY,
    apiUrl: options.serperApiUrl,
    fetchFn: options.fetchFn,
  });

  app.post("/connector/sourcex/search", async (req, reply) => {
    const body = req.body as { query?: unknown; gl?: unknown; num?: unknown } | null;
    if (typeof body?.query !== "string" || body.query.trim().length === 0) {
      return reply.code(400).send({ error: "BAD_REQUEST" });
    }
    try {
      return await serperClient.search({
        query: body.query,
        gl: typeof body.gl === "string" ? body.gl : "lk",
        num: typeof body.num === "number" ? body.num : 5,
      });
    } catch (err) {
      if (err instanceof SerperSearchError) {
        return reply.code(err.httpStatus).send({ error: err.code, message: err.message });
      }
      return reply.code(502).send({ error: err instanceof Error ? err.message : "SEARCH_FAILED" });
    }
  });

  app.post("/connector/sourcex/fetch", async (req, reply) => {
    const body = req.body as { url?: unknown } | null;
    if (typeof body?.url !== "string" || body.url.trim().length === 0) {
      return reply.code(400).send({ error: "BAD_REQUEST" });
    }
    try {
      return await safeFetchPublicUrl(body.url, { fetchFn: options.fetchFn });
    } catch (err) {
      if (err instanceof SourceXSecurityError) {
        return reply.code(403).send({ error: err.code, message: err.message });
      }
      return reply.code(502).send({ error: "FETCH_FAILED" });
    }
  });

  return app;
}

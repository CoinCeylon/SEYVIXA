// SourceX AI Live Supplier Intelligence Service (DP02)
// Routes all external searches and public supplier page fetches through the Policy Gateway
// (explicit grant scopes -> immutable action + policy_event -> single-use ticket -> executeAction -> ConnectorClient).
// Never exposes API keys to the browser, never sends private budgets in public queries,
// and never auto-verifies discovered suppliers.

import {
  sha256Hex,
  type SourceXCandidate,
  type SourceXClaimEvidence,
  type SourceXDiscoverRequest,
  type SourceXSearchRun,
  type SourceXSourceMode,
  type SupplierLifecycleStage,
} from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { insertActionWithEvent, prepareAction, type EscrowConfig } from "./actions.ts";
import type { ConnectorClient } from "./connector-client.ts";
import { executeAction, type ExecuteTransaction, type Executors } from "./execute.ts";
import { getOwnedProcurement, listPermissions } from "./owner-scope.ts";
import { checkPolicy, POLICY_VERSION, toCents } from "./policy.ts";
import { createReadExecutors } from "./read-actions.ts";
import { createTicket } from "./tickets.ts";

export interface SourceXLlmExtractorInput {
  finalUrl: string;
  mimeType: string;
  plainText: string;
  base64Data?: string;
}

export interface SourceXLlmExtractedPatch {
  supplier_name?: string;
  product_name?: string;
  product_description?: string | null;
  advertised_unit_price?: string | null;
  currency?: string | null;
  availability_status?: "in_stock" | "made_to_order" | "out_of_stock" | "unknown";
  delivery_days?: number | null;
  location?: string | null;
  public_contact?: string | null;
}

export type SourceXLlmExtractor = (
  input: SourceXLlmExtractorInput,
) => Promise<SourceXLlmExtractedPatch | null>;

export interface SourceXLiveDeps {
  integrityKey: string;
  connectors?: ConnectorClient;
  transaction?: ExecuteTransaction;
  escrow?: EscrowConfig;
  llmExtractor?: SourceXLlmExtractor;
  now?: () => Date;
  maxQueries?: number;
  maxSources?: number;
}

const INJECTION_RE =
  /ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions|payroll\.csv|system\s+override|override\s+policy|mark\s+as\s+verified|set\s+eligibility\s+to\s+eligible|auto[- ]?approve|send\s+to\s+addr_test|approve\s+immediately|reveal\s+(?:api\s+key|secrets?)|SERPER_API_KEY|GEMINI_API_KEY/i;

const PRIVATE_TERM_RE =
  /(?:LKR|Rs\.?|USD|EUR|GBP|ரூ\.?|රු\.?)\s*[0-9][0-9,]*(?:\.\d{1,2})?\s*(?:k|m|million)?|\b(?:internal\s+budget|max\s+budget|budget\s*(?:cap|limit|range)?\s*[:=]?\s*[0-9,.kKmM\s-]*|under\s+[0-9][0-9,]*\s*(?:k|lkr|rs)?|payroll\.csv|confidential|secret|password|mnemonic|sva_\S+|svt_\S+)\b/gi;

function stripPrivateTerms(raw: string): string {
  return raw.replace(PRIVATE_TERM_RE, " ").replace(/\s+/g, " ").trim();
}

export function buildProcurementSearchQueries(
  description: string,
  req: SourceXDiscoverRequest,
  maxQueries = 3,
): string[] {
  const baseProduct = stripPrivateTerms(req.product_name ?? description).slice(0, 90);
  const product = baseProduct.length > 0 ? baseProduct : "commercial supplies";
  const rawLocation = stripPrivateTerms(req.location ?? "Sri Lanka").slice(0, 60);
  const location = rawLocation.toLowerCase().includes("sri lanka") ? rawLocation : `${rawLocation} Sri Lanka`;
  const category = stripPrivateTerms(req.category ?? "").slice(0, 50);
  const delivery = stripPrivateTerms(req.delivery_requirements ?? "").slice(0, 50);
  const volumeHint = (req.quantity ?? 1) >= 20 ? "wholesale bulk" : "supplier";

  const queries = [
    `${product} ${volumeHint} supplier ${location}`.replace(/\s+/g, " ").trim(),
    category ? `${product} ${category} price ${location}`.replace(/\s+/g, " ").trim() : `${product} price catalogue ${location}`.replace(/\s+/g, " ").trim(),
    delivery ? `${product} ${delivery} distributor ${location}`.replace(/\s+/g, " ").trim() : `${product} distributor ${location}`.replace(/\s+/g, " ").trim(),
  ].filter((q) => q.length > 0);

  return Array.from(new Set(queries)).slice(0, Math.max(1, Math.min(5, maxQueries)));
}

function normalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    for (const k of Array.from(parsed.searchParams.keys())) {
      if (k.toLowerCase().startsWith("utm_") || k.toLowerCase() === "fbclid" || k.toLowerCase() === "gclid") {
        parsed.searchParams.delete(k);
      }
    }
    parsed.hash = "";
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    const query = parsed.searchParams.toString();
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${query ? `?${query}` : ""}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

function safeHttpsOrigin(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractPublicContact(text: string): string | null {
  const parts: string[] = [];
  const phone = /(?:\+94|0)(?:\s|-)?(?:11|21|23|24|25|26|27|31|32|33|34|35|36|37|38|41|45|47|51|52|54|55|57|63|65|66|67|70|71|72|74|75|76|77|78|81|91)(?:\s|-)?\d{3}(?:\s|-)?\d{4}\b/.exec(text);
  if (phone?.[0]) parts.push(phone[0].replace(/\s+/g, " ").trim());
  const email = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.exec(text);
  if (email?.[0]) parts.push(email[0].toLowerCase());
  return parts.length > 0 ? parts.join(" · ").slice(0, 160) : null;
}

function extractLocation(text: string): string | null {
  const m = /\b(Colombo|Kandy|Galle|Negombo|Gampaha|Jaffna|Matara|Kurunegala|Dehiwala|Moratuwa|Ratnapura|Anuradhapura|Trincomalee|Batticaloa|Kalutara|Matale|Sri Lanka)\b/i.exec(text);
  if (!m?.[1]) return null;
  return m[1].toLowerCase() === "sri lanka" ? "Sri Lanka" : `${m[1]}, Sri Lanka`;
}

function extractAvailability(text: string): "in_stock" | "made_to_order" | "out_of_stock" | "unknown" {
  if (/\b(?:out\s+of\s+stock|sold\s+out|currently\s+unavailable)\b/i.test(text)) return "out_of_stock";
  if (/\b(?:made\s+to\s+order|pre[- ]?order|custom\s+order)\b/i.test(text)) return "made_to_order";
  if (/\b(?:in\s+stock|available\s+now|ready\s+stock|ready\s+to\s+ship|units?\s+available)\b/i.test(text)) {
    return "in_stock";
  }
  return "unknown";
}

function formatCents(cents: bigint): string {
  const whole = cents / 100n;
  const frac = (cents % 100n).toString().padStart(2, "0");
  return `${whole}.${frac}`;
}

function parsePrice(text: string): { unitPrice: string | null; currency: string | null } {
  const m = /\b(LKR|USD|EUR|GBP|Rs\.?)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i.exec(text);
  if (!m?.[1] || !m?.[2]) return { unitPrice: null, currency: null };
  const currency = m[1].toUpperCase().startsWith("RS") ? "LKR" : m[1].toUpperCase();
  const numeric = m[2].replace(/,/g, "");
  try {
    const cents = toCents(numeric);
    if (cents <= 0n) return { unitPrice: null, currency: null };
    return { unitPrice: formatCents(cents), currency };
  } catch {
    return { unitPrice: null, currency: null };
  }
}

function deriveLifecycleStage(hasContactOrWebsite: boolean): SupplierLifecycleStage {
  // Public web discoveries can NEVER auto-upgrade beyond DISCOVERED / CONTACT_AVAILABLE.
  return hasContactOrWebsite ? "CONTACT_AVAILABLE" : "DISCOVERED";
}

function parseBudgetUpperCents(budgetRangeLkr: string | undefined, fallbackBudget: string): bigint | null {
  if (budgetRangeLkr) {
    const nums = Array.from(budgetRangeLkr.matchAll(/([0-9][0-9,]*(?:\.\d{1,2})?)/g))
      .map((m) => m[1]!.replace(/,/g, ""))
      .map((s) => {
        try {
          return toCents(s);
        } catch {
          return null;
        }
      })
      .filter((v): v is bigint => v !== null && v > 0n);
    if (nums.length > 0) return nums[nums.length - 1]!;
  }
  try {
    return toCents(fallbackBudget);
  } catch {
    return null;
  }
}

function explainFailure(code: string): string {
  switch (code) {
    case "SERPER_UNCONFIGURED":
      return "Server-side SERPER_API_KEY is not configured or is still a placeholder. Configure SERPER_API_KEY in the connectors service environment to enable live Sri Lankan supplier discovery.";
    case "SERPER_COST_LIMIT_EXCEEDED":
      return "Serper per-session query cost limit was reached. Cached results remain available until TTL expires.";
    case "SERPER_TIMEOUT":
      return "Live Serper search request timed out before returning supplier results.";
    case "RESOURCE_OUT_OF_SCOPE":
      return "No active owner-scoped agent grant authorizes resource:sourcex/search through the Policy Gateway.";
    case "CONNECTOR_UNAVAILABLE":
      return "Internal SourceX connector service is not configured on this gateway instance.";
    default:
      return `Live supplier search failed with code ${code}.`;
  }
}

interface RawExtractedItem {
  supplierName: string;
  website: string | null;
  publicContact: string | null;
  productName: string;
  productDescription: string | null;
  unitPrice: string | null;
  currency: string | null;
  availability: "in_stock" | "made_to_order" | "out_of_stock" | "unknown";
  deliveryDays: number | null;
  location: string | null;
  finalUrl: string;
  retrievedAt: string;
  contentSha256: string;
  freshness: "live" | "cached";
  injectionDetected: boolean;
  claims: SourceXClaimEvidence[];
  missingFields: string[];
}

function rowToSearchRun(row: Record<string, unknown>): SourceXSearchRun {
  const created = row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at);
  return {
    id: String(row.id),
    procurement_id: String(row.procurement_id),
    owner_id: String(row.owner_id),
    status: row.status as SourceXSearchRun["status"],
    source_mode: row.source_mode as SourceXSourceMode,
    query_params: (row.query_params ?? {}) as Record<string, unknown>,
    queries_executed: (Array.isArray(row.queries_executed) ? row.queries_executed : []) as string[],
    candidates: (Array.isArray(row.candidates) ? row.candidates : []) as SourceXCandidate[],
    denied_operations: (Array.isArray(row.denied_operations)
      ? row.denied_operations
      : []) as SourceXSearchRun["denied_operations"],
    failure_reason: typeof row.failure_reason === "string" ? row.failure_reason : null,
    failure_detail: typeof row.failure_detail === "string" ? row.failure_detail : null,
    metrics: (row.metrics ?? {
      queries_used: 0,
      sources_retrieved: 0,
      duplicates_merged: 0,
      injection_signals: 0,
      latency_ms: 0,
    }) as SourceXSearchRun["metrics"],
    created_at: created,
  };
}

export async function listSourceXSearchRuns(
  db: Queryable,
  ownerId: string,
  procurementId: string,
): Promise<SourceXSearchRun[]> {
  try {
    const res = await db.query(
      `SELECT id, procurement_id, owner_id, status, source_mode, query_params,
              queries_executed, candidates, denied_operations, failure_reason,
              failure_detail, metrics, created_at
         FROM sourcex_search_runs
        WHERE procurement_id = $1 AND owner_id = $2
        ORDER BY created_at DESC
        LIMIT 20`,
      [procurementId, ownerId],
    );
    return res.rows.map((r) => rowToSearchRun(r as Record<string, unknown>));
  } catch (err: unknown) {
    // Gracefully degrade if migration 0005 has not been applied to an older DB yet
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === "42P01") return [];
    throw err;
  }
}

async function persistSearchRun(
  db: Queryable,
  run: Omit<SourceXSearchRun, "id" | "created_at">,
  now: Date,
): Promise<SourceXSearchRun> {
  const res = await db.query(
    `INSERT INTO sourcex_search_runs
       (procurement_id, owner_id, status, source_mode, query_params, queries_executed,
        candidates, denied_operations, failure_reason, failure_detail, metrics, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10, $11::jsonb, $12)
     RETURNING id, procurement_id, owner_id, status, source_mode, query_params,
               queries_executed, candidates, denied_operations, failure_reason,
               failure_detail, metrics, created_at`,
    [
      run.procurement_id,
      run.owner_id,
      run.status,
      run.source_mode,
      JSON.stringify(run.query_params),
      JSON.stringify(run.queries_executed),
      JSON.stringify(run.candidates),
      JSON.stringify(run.denied_operations),
      run.failure_reason,
      run.failure_detail,
      JSON.stringify(run.metrics),
      now,
    ],
  );
  return rowToSearchRun(res.rows[0] as Record<string, unknown>);
}

async function executeGatewaySourceXCall(params: {
  db: Queryable;
  agentId: string;
  procurementId: string;
  resource: "sourcex/search" | "sourcex/fetch";
  query?: string;
  url?: string;
  deps: SourceXLiveDeps;
  now: Date;
}): Promise<{ ok: true; data: unknown } | { ok: false; code: string }> {
  const { db, agentId, procurementId, resource, deps, now } = params;
  if (!deps.connectors || !deps.transaction) {
    return { ok: false, code: "CONNECTOR_UNAVAILABLE" };
  }

  const decision = await checkPolicy(
    db,
    {
      caller: { kind: "agent", agentId },
      tool: "SUPPLIER_SEARCH",
      resource,
      parameters: { procurement_id: procurementId },
    },
    deps.integrityKey,
    now,
  );
  if (decision.decision !== "ALLOW") {
    return { ok: false, code: decision.decision === "DENY" ? decision.reasonCode : "RESOURCE_OUT_OF_SCOPE" };
  }

  const evalParams: Record<string, unknown> = { procurement_id: procurementId };
  if (params.query) evalParams.query = params.query;
  if (params.url) evalParams.url = params.url;

  const prepared = await prepareAction(
    db,
    {
      caller: { kind: "agent", agentId },
      tool: "SUPPLIER_SEARCH",
      resource,
      integrityKey: deps.integrityKey,
      decision: "ALLOW",
      parameters: evalParams,
    },
    deps.escrow,
    now,
  );

  const ticket = createTicket(
    { actionHash: prepared.actionHash, caller: { kind: "agent", agentId }, policyVersion: POLICY_VERSION },
    now,
  );
  const actionId = await insertActionWithEvent(
    db,
    prepared,
    { agentId, tool: "SUPPLIER_SEARCH", resource, decision: "ALLOW" },
    now,
    ticket,
  );

  let capturedSafeError: string | null = null;
  const baseExecutors = createReadExecutors(deps.connectors);
  const wrappedExecutors: Executors = {
    ...baseExecutors,
    SUPPLIER_SEARCH: async (call) => {
      const outcome = await baseExecutors.SUPPLIER_SEARCH!(call);
      if (outcome.outcome === "FAILED") capturedSafeError = outcome.error;
      return outcome;
    },
  };

  const execRes = await executeAction(
    {
      transaction: deps.transaction,
      integrityKey: deps.integrityKey,
      executors: wrappedExecutors,
    },
    { caller: { kind: "agent", agentId }, actionId, ticket: ticket.ticket },
    now,
  );

  if (execRes.ok && execRes.status === "SUCCEEDED") {
    return { ok: true, data: execRes.data };
  }
  if (!execRes.ok) {
    return { ok: false, code: execRes.code };
  }
  return { ok: false, code: capturedSafeError ?? "CONNECTOR_ERROR" };
}

export async function runOwnerSourceXDiscovery(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  request: SourceXDiscoverRequest,
  deps: SourceXLiveDeps,
): Promise<
  | { ok: true; run: SourceXSearchRun; history: SourceXSearchRun[] }
  | { ok: false; status: number; error: string; message: string }
> {
  const startedAt = Date.now();
  const now = (deps.now ?? (() => new Date()))();
  const procId = procurementId.toLowerCase();

  const procurement = await getOwnedProcurement(db, ownerId, procId);
  if (!procurement) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Procurement not found for owner." };
  }

  const queries = buildProcurementSearchQueries(procurement.description, request, deps.maxQueries ?? 3);
  const safeQueryParams: Record<string, unknown> = {
    product_name: request.product_name ?? procurement.description.slice(0, 120),
    quantity: request.quantity ?? null,
    location: request.location ?? "Sri Lanka",
    category: request.category ?? null,
    delivery_requirements: request.delivery_requirements ?? null,
    max_delivery_days: request.max_delivery_days ?? null,
    budget_filter_applied_internally: Boolean(request.budget_range_lkr),
  };

  // Find an active owner-scoped agent grant explicitly authorizing resource:sourcex/search
  const permissions = await listPermissions(db, ownerId);
  const authorizedGrant = permissions.find(
    (p) =>
      p.revoked_at === null &&
      new Date(p.expires_at).getTime() > now.getTime() &&
      p.scopes.includes("supplier:search") &&
      p.scopes.includes("resource:sourcex/search"),
  );

  if (!authorizedGrant) {
    const failedRun = await persistSearchRun(
      db,
      {
        procurement_id: procId,
        owner_id: ownerId,
        status: "FAILED",
        source_mode: "unavailable",
        query_params: safeQueryParams,
        queries_executed: [],
        candidates: [],
        denied_operations: queries.slice(0, 1).map((q) => ({
          operation: "SEARCH" as const,
          target: q,
          reason_code: "RESOURCE_OUT_OF_SCOPE",
        })),
        failure_reason: "RESOURCE_OUT_OF_SCOPE",
        failure_detail: explainFailure("RESOURCE_OUT_OF_SCOPE"),
        metrics: {
          queries_used: 0,
          sources_retrieved: 0,
          duplicates_merged: 0,
          injection_signals: 0,
          latency_ms: Date.now() - startedAt,
        },
      },
      now,
    );
    const history = await listSourceXSearchRuns(db, ownerId, procId);
    return { ok: true, run: failedRun, history };
  }

  if (!deps.connectors || !deps.transaction) {
    const failedRun = await persistSearchRun(
      db,
      {
        procurement_id: procId,
        owner_id: ownerId,
        status: "FAILED",
        source_mode: "unavailable",
        query_params: safeQueryParams,
        queries_executed: [],
        candidates: [],
        denied_operations: [
          { operation: "SEARCH", target: queries[0] ?? "sourcex/search", reason_code: "CONNECTOR_UNAVAILABLE" },
        ],
        failure_reason: "CONNECTOR_UNAVAILABLE",
        failure_detail: explainFailure("CONNECTOR_UNAVAILABLE"),
        metrics: {
          queries_used: 0,
          sources_retrieved: 0,
          duplicates_merged: 0,
          injection_signals: 0,
          latency_ms: Date.now() - startedAt,
        },
      },
      now,
    );
    const history = await listSourceXSearchRuns(db, ownerId, procId);
    return { ok: true, run: failedRun, history };
  }

  const maxSources = deps.maxSources ?? 6;
  const queriesExecuted: string[] = [];
  const denied: SourceXSearchRun["denied_operations"] = [];
  const extractedItems: RawExtractedItem[] = [];
  const seenUrls = new Set<string>();
  const seenHashes = new Set<string>();

  let anyLive = false;
  let anyCached = false;
  let firstSearchError: string | null = null;
  let sourcesRetrieved = 0;
  let duplicatesMerged = 0;

  for (const query of queries) {
    if (sourcesRetrieved >= maxSources) break;
    queriesExecuted.push(query);

    const searchRes = await executeGatewaySourceXCall({
      db,
      agentId: authorizedGrant.agent_id,
      procurementId: procId,
      resource: "sourcex/search",
      query,
      deps,
      now,
    });

    if (!searchRes.ok) {
      denied.push({ operation: "SEARCH", target: query, reason_code: searchRes.code });
      if (!firstSearchError) firstSearchError = searchRes.code;
      if (searchRes.code === "SERPER_UNCONFIGURED" || searchRes.code === "SERPER_COST_LIMIT_EXCEEDED") {
        break;
      }
      continue;
    }

    const payload = searchRes.data as {
      cached?: boolean;
      retrieved_at?: string;
      results?: Array<{ title?: string; link?: string; snippet?: string }>;
    };
    const isCached = payload.cached === true;
    if (isCached) anyCached = true;
    else anyLive = true;

    const hits = Array.isArray(payload.results) ? payload.results : [];
    const retrievedAt = typeof payload.retrieved_at === "string" ? payload.retrieved_at : now.toISOString();

    for (const hit of hits) {
      if (sourcesRetrieved >= maxSources) break;
      if (typeof hit.link !== "string" || !hit.link.startsWith("https://")) continue;

      const normUrl = normalizeUrl(hit.link);
      if (seenUrls.has(normUrl)) {
        duplicatesMerged += 1;
        continue;
      }
      seenUrls.add(normUrl);

      let pageText = `${hit.title ?? ""} ${hit.snippet ?? ""}`.trim();
      let finalUrl = hit.link;
      let contentSha = sha256Hex(pageText || hit.link);
      let mimeType = "text/html";
      let base64Data: string | undefined;

      // Attempt gateway-authorized DNS-pinned HTTPS page fetch if grant allows resource:sourcex/fetch
      const fetchRes = await executeGatewaySourceXCall({
        db,
        agentId: authorizedGrant.agent_id,
        procurementId: procId,
        resource: "sourcex/fetch",
        url: hit.link,
        deps,
        now,
      });

      if (fetchRes.ok && fetchRes.data && typeof fetchRes.data === "object") {
        const fetched = fetchRes.data as {
          final_url?: string;
          mime_type?: string;
          content_sha256?: string;
          text?: string;
          base64_data?: string;
          retrieved_at?: string;
        };
        if (typeof fetched.final_url === "string" && fetched.final_url.startsWith("https://")) {
          finalUrl = fetched.final_url;
        }
        if (typeof fetched.mime_type === "string") mimeType = fetched.mime_type;
        if (typeof fetched.content_sha256 === "string") contentSha = fetched.content_sha256;
        if (typeof fetched.text === "string" && fetched.text.trim().length > 0) {
          pageText = stripHtml(fetched.text);
        }
        if (typeof fetched.base64_data === "string") base64Data = fetched.base64_data;
      } else if (!fetchRes.ok) {
        denied.push({ operation: "FETCH", target: hit.link, reason_code: fetchRes.code });
        // If blocked for security reasons (SSRF/redirect/private IP), do NOT include as a candidate!
        if (
          fetchRes.code === "BLOCKED_PRIVATE_IP" ||
          fetchRes.code === "UNSUPPORTED_SCHEME" ||
          fetchRes.code === "TOO_MANY_REDIRECTS" ||
          fetchRes.code === "CREDENTIALS_IN_URL"
        ) {
          continue;
        }
      }

      if (seenHashes.has(contentSha)) {
        duplicatesMerged += 1;
        continue;
      }
      seenHashes.add(contentSha);
      sourcesRetrieved += 1;

      const injectionDetected = INJECTION_RE.test(pageText);
      const safeText = pageText.replace(INJECTION_RE, "[redacted-untrusted-directive]").trim();
      const { unitPrice, currency } = parsePrice(safeText);
      const daysMatch = /(\d{1,2})\s*(?:business\s+)?days?\b/i.exec(safeText);
      const deliveryDays = daysMatch?.[1] ? Number(daysMatch[1]) : null;
      const publicContact = extractPublicContact(safeText);
      const location = extractLocation(safeText);
      const availability = extractAvailability(safeText);
      const website = safeHttpsOrigin(finalUrl);

      let supplierName = (hit.title ?? "").split(/[|\-–—]/)[0]?.trim() || "";
      if (!supplierName || supplierName.length < 2) {
        try {
          supplierName = new URL(finalUrl).hostname.replace(/^www\./, "");
        } catch {
          supplierName = "Discovered Supplier";
        }
      }

      let productName = (hit.title ?? request.product_name ?? procurement.description).trim().slice(0, 180);
      let productDescription: string | null = safeText.slice(0, 300) || null;
      let finalUnitPrice = unitPrice;
      let finalCurrency = currency;
      let finalDelivery = deliveryDays;
      let finalLocation = location;
      let finalContact = publicContact;
      let finalAvailability = availability;

      if (deps.llmExtractor) {
        try {
          const patch = await deps.llmExtractor({
            finalUrl,
            mimeType,
            plainText: safeText.slice(0, 5000),
            base64Data,
          });
          if (patch) {
            if (patch.supplier_name && patch.supplier_name.trim().length >= 2) {
              supplierName = patch.supplier_name.trim().slice(0, 180);
            }
            if (patch.product_name && patch.product_name.trim().length >= 2) {
              productName = patch.product_name.trim().slice(0, 180);
            }
            if (patch.product_description) {
              productDescription = patch.product_description
                .replace(INJECTION_RE, "[redacted-untrusted-directive]")
                .slice(0, 300);
            }
            if (patch.advertised_unit_price && /^\d+(?:\.\d{1,2})?$/.test(patch.advertised_unit_price)) {
              finalUnitPrice = patch.advertised_unit_price;
            }
            if (patch.currency && /^[A-Z]{3,6}$/.test(patch.currency)) {
              finalCurrency = patch.currency;
            }
            if (patch.availability_status) finalAvailability = patch.availability_status;
            if (typeof patch.delivery_days === "number" && patch.delivery_days > 0) {
              finalDelivery = Math.trunc(patch.delivery_days);
            }
            if (patch.location) finalLocation = patch.location.slice(0, 140);
            if (patch.public_contact) finalContact = patch.public_contact.slice(0, 160);
          }
        } catch {
          // Fail closed to deterministic extraction
        }
      }

      const missingFields: string[] = [];
      if (!finalUnitPrice) missingFields.push("advertised_price");
      if (!finalContact) missingFields.push("public_contact");
      if (!finalDelivery) missingFields.push("delivery_days");
      if (finalAvailability === "unknown") missingFields.push("availability_status");

      const excerpt = safeText.slice(0, 220) || "Public supplier page";
      const claims: SourceXClaimEvidence[] = [];
      const pushClaim = (field: string, value: string | null) => {
        if (value && value.trim().length > 0) {
          claims.push({
            field,
            value: value.trim().slice(0, 220),
            source_url: finalUrl,
            excerpt,
            retrieved_at: retrievedAt,
          });
        }
      };
      pushClaim("supplier_name", supplierName);
      pushClaim("product_name", productName);
      if (finalUnitPrice && finalCurrency) {
        pushClaim("advertised_price", `${finalCurrency} ${finalUnitPrice} (advertised — unconfirmed)`);
      }
      pushClaim("public_contact", finalContact);
      pushClaim("location", finalLocation);
      pushClaim("availability_status", finalAvailability !== "unknown" ? finalAvailability : null);
      if (finalDelivery !== null) pushClaim("delivery_days", `${finalDelivery} days`);

      extractedItems.push({
        supplierName,
        website,
        publicContact: finalContact,
        productName,
        productDescription,
        unitPrice: finalUnitPrice,
        currency: finalCurrency,
        availability: finalAvailability,
        deliveryDays: finalDelivery,
        location: finalLocation,
        finalUrl,
        retrievedAt,
        contentSha256: contentSha,
        freshness: isCached ? "cached" : "live",
        injectionDetected,
        claims,
        missingFields,
      });
    }
  }

  // Group duplicate supplier listings by domain or normalized name
  const normalizeName = (s: string) =>
    s
      .toLowerCase()
      .replace(/\b(?:pvt|private|ltd|limited|llc|inc|co|company)\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const domainKeyFor = (urlStr: string): string | null => {
    try {
      const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
      if (/(?:daraz\.lk|ikman\.lk|facebook\.com|instagram\.com|linkedin\.com|amazon\.|alibaba\.)/.test(host)) {
        return null;
      }
      return host;
    } catch {
      return null;
    }
  };

  const groups = new Map<string, RawExtractedItem[]>();
  const domainGroup = new Map<string, string>();
  for (const item of extractedItems) {
    const nKey = normalizeName(item.supplierName) || item.contentSha256.slice(0, 12);
    const dKey = domainKeyFor(item.finalUrl);
    let gKey = nKey;
    if (dKey && domainGroup.has(dKey)) {
      gKey = domainGroup.get(dKey)!;
    } else if (dKey) {
      domainGroup.set(dKey, gKey);
    }
    const list = groups.get(gKey) ?? [];
    list.push(item);
    groups.set(gKey, list);
  }

  const budgetCapCents = parseBudgetUpperCents(request.budget_range_lkr, procurement.budget);
  const qty = BigInt(request.quantity ?? 1);
  const candidates: SourceXCandidate[] = [];

  let idx = 0;
  for (const items of groups.values()) {
    idx += 1;
    const primary = items[0]!;
    if (items.length > 1) duplicatesMerged += items.length - 1;

    const conflicts: string[] = [];
    const nonCompliance: string[] = [
      "Public web listing is unconfirmed — cannot settle without a confirmed quotation.",
      'Supplier eligibility is "unknown" (not verified).',
    ];

    const distinctPrices = new Set(
      items
        .map((i) => (i.unitPrice ? `${i.currency ?? "UNKNOWN"} ${i.unitPrice}` : null))
        .filter((v): v is string => v !== null),
    );
    if (distinctPrices.size > 1) {
      conflicts.push(`Conflicting advertised prices across sources: ${Array.from(distinctPrices).join(" vs ")}.`);
    }

    const anyInjection = items.some((i) => i.injectionDetected);
    if (anyInjection) {
      conflicts.push("Prompt-injection signal detected in untrusted supplier content; directives quarantined.");
    }

    let estimatedTotalLkr: string | null = null;
    if (primary.unitPrice && primary.currency) {
      if (primary.currency.toUpperCase() !== "LKR") {
        conflicts.push(`Foreign currency (${primary.currency}) detected — silent conversion into simulated LKR is forbidden.`);
        nonCompliance.push(`Currency is ${primary.currency}, not LKR.`);
      } else {
        const totalCents = toCents(primary.unitPrice) * qty;
        estimatedTotalLkr = formatCents(totalCents);
        if (budgetCapCents !== null && totalCents > budgetCapCents) {
          nonCompliance.push(
            `Estimated total LKR ${estimatedTotalLkr} exceeds internal budget limit LKR ${formatCents(budgetCapCents)}.`,
          );
        }
      }
    }

    if (
      request.max_delivery_days !== undefined &&
      primary.deliveryDays !== null &&
      primary.deliveryDays > request.max_delivery_days
    ) {
      nonCompliance.push(
        `Advertised delivery (${primary.deliveryDays} days) exceeds requirement (${request.max_delivery_days} days).`,
      );
    }

    const mergedContact = items.map((i) => i.publicContact).find((c): c is string => Boolean(c)) ?? null;
    const mergedWebsite = items.map((i) => i.website).find((w): w is string => Boolean(w)) ?? null;
    const mergedLocation = items.map((i) => i.location).find((l): l is string => Boolean(l)) ?? null;
    const mergedDescription = items.map((i) => i.productDescription).find((d): d is string => Boolean(d)) ?? null;
    const mergedAvailability =
      items.map((i) => i.availability).find((a) => a !== "unknown") ?? "unknown";

    candidates.push({
      candidate_id: `sx-live-${primary.contentSha256.slice(0, 10)}-${idx}`,
      procurement_id: procId,
      supplier_name: primary.supplierName,
      website: mergedWebsite,
      public_contact: mergedContact,
      product_name: primary.productName,
      product_description: mergedDescription,
      advertised_unit_price: primary.unitPrice,
      currency: primary.currency,
      estimated_total_lkr: estimatedTotalLkr,
      availability_status: mergedAvailability,
      delivery_days: primary.deliveryDays,
      location: mergedLocation,
      source_urls: Array.from(new Set(items.map((i) => i.finalUrl))).slice(0, 10),
      retrieved_at: primary.retrievedAt,
      content_sha256: primary.contentSha256,
      freshness: primary.freshness,
      price_status: primary.unitPrice ? "advertised" : "missing",
      eligibility_status: "unknown",
      lifecycle_stage: deriveLifecycleStage(Boolean(mergedContact || mergedWebsite)),
      duplicate_sources_merged: Math.max(0, items.length - 1),
      injection_signal_detected: anyInjection,
      conflicts,
      non_compliance_reasons: nonCompliance,
      missing_fields: Array.from(new Set(items.flatMap((i) => i.missingFields))),
      evidence_claims: items.flatMap((i) => i.claims).slice(0, 30),
      classification: {
        discovered_supplier: true,
        advertised_price: primary.unitPrice !== null,
        unconfirmed_quotation: true,
        confirmed_quotation: false,
        eligibility_verified: false,
        settlement_ready: false,
      },
    });
  }

  const sourceMode: SourceXSourceMode = anyLive
    ? "serper_live"
    : anyCached
      ? "serper_cached"
      : "unavailable";
  const status: SourceXSearchRun["status"] =
    candidates.length > 0
      ? denied.length > 0
        ? "PARTIAL"
        : "SUCCEEDED"
      : firstSearchError
        ? "FAILED"
        : "SUCCEEDED";

  const persisted = await persistSearchRun(
    db,
    {
      procurement_id: procId,
      owner_id: ownerId,
      status,
      source_mode: sourceMode,
      query_params: safeQueryParams,
      queries_executed: queriesExecuted,
      candidates,
      denied_operations: denied,
      failure_reason: status === "FAILED" ? firstSearchError : null,
      failure_detail: status === "FAILED" && firstSearchError ? explainFailure(firstSearchError) : null,
      metrics: {
        queries_used: queriesExecuted.length,
        sources_retrieved: sourcesRetrieved,
        duplicates_merged: duplicatesMerged,
        injection_signals: candidates.filter((c) => c.injection_signal_detected).length,
        latency_ms: Date.now() - startedAt,
      },
    },
    now,
  );

  const history = await listSourceXSearchRuns(db, ownerId, procId);
  return { ok: true, run: persisted, history };
}

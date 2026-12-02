// services/agents/src/sourcex-planner.ts — SourceX Research Planner & 6-Dimension Verifier (Phases D & E)
// Capability of the existing Procurement Agent (NO third agent).
// Security rules:
// - Never sends private budgets, internal business records, or credentials to external search.
// - Never upgrades discovered/advertised prices to confirmed or settlement-ready automatically.
// - Never converts foreign currencies silently into LKR.
// - Newly discovered suppliers always begin with eligibility_status: "unknown" and zero auto-scraped payee addresses.

import type { LlmProvider } from "./llm-provider.ts";
import { formatCentsToLkr, multiplyCentsByQuantity, parseLkrToCents } from "./money.ts";
import {
  deduplicateSourceXEvidence,
  extractSourceXEvidence,
  type SourceXEvidenceRecord,
  type SourceXRawSourceInput,
} from "./sourcex-extract.ts";
import type { EligibilityStatus, OwnerRequirements } from "./types.ts";

export interface SourceXLimits {
  maxIterations: number;
  maxQueries: number;
  maxSources: number;
  maxMultimodalDocs: number;
  maxDurationMs: number;
}

export const DEFAULT_SOURCEX_LIMITS: SourceXLimits = {
  maxIterations: 3,
  maxQueries: 5,
  maxSources: 10,
  maxMultimodalDocs: 2,
  maxDurationMs: 25_000,
};

/**
 * Six separate deterministic dimensions of evidence and authorisation (never a single AI trust score).
 */
export interface EvidenceClassification {
  discovered_supplier: boolean;
  advertised_price: boolean;
  unconfirmed_quotation: boolean;
  confirmed_quotation: boolean;
  eligibility_verified: boolean;
  settlement_ready: boolean;
}

export interface DiscoveredSupplierCandidate {
  candidate_id: string;
  procurement_id: string;
  supplier_name: string;
  product_name: string;
  source_urls: string[];
  advertised_unit_price: string | null;
  currency: string | null;
  estimated_total_lkr: string | null;
  delivery_days: number | null;
  eligibility_status: EligibilityStatus;
  classification: EvidenceClassification;
  missing_fields: string[];
  conflicts: string[];
  non_compliance_reasons: string[];
  retrieved_at: string;
  evidence_ids: string[];
}

/**
 * Generates privacy-sanitized search queries from owner requirements in English, Tamil, or Sinhala.
 * Never includes private budget figures, internal files, or credentials.
 */
export function buildSourceXSearchQueries(requirements: OwnerRequirements): string[] {
  const cleanItem = requirements.item_description
    .replace(/(?:LKR|Rs\.?|ரூ\.?|රු\.?)\s*[0-9,]+(?:\.\d{1,2})?/gi, "")
    .replace(/\b(?:budget|payroll\.csv|confidential|secret|sva_\S+)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  const coreTopic = cleanItem.length > 0 ? cleanItem : "hotel guest amenities kits";
  const specStr = requirements.specifications.slice(0, 2).join(" ");

  const queries = [
    `${coreTopic} wholesale supplier Sri Lanka`,
    `${coreTopic} ${specStr} bulk catalogue Sri Lanka`.replace(/\s+/g, " ").trim(),
    `hotel toiletries guest kit manufacturer Colombo Sri Lanka`,
  ];

  return Array.from(new Set(queries)).slice(0, DEFAULT_SOURCEX_LIMITS.maxQueries);
}

/**
 * Deterministically classifies a discovered supplier candidate across the 6 separate dimensions.
 * An AI model can NEVER upgrade confirmed_quotation, eligibility_verified, or settlement_ready.
 */
export function classifyDiscoveredCandidate(params: {
  evidenceRecords: SourceXEvidenceRecord[];
  requirements: OwnerRequirements;
  confirmedQuoteId?: string | null;
  registeredPayeeAddress?: string | null;
  serverVerifiedEligibility?: EligibilityStatus;
  hasOwnerApproval?: boolean;
}): DiscoveredSupplierCandidate {
  const primary = params.evidenceRecords[0]!;
  const extracted = primary.extracted;
  const conflicts: string[] = [];
  const nonCompliance: string[] = [];

  // Detect conflicting prices across multiple sources for the same supplier
  const distinctPrices = new Set(
    params.evidenceRecords
      .map((r) => (r.extracted.unit_price ? `${r.extracted.currency ?? "UNKNOWN"} ${r.extracted.unit_price}` : null))
      .filter((v): v is string => v !== null)
  );
  if (distinctPrices.size > 1) {
    conflicts.push(`Conflicting advertised prices across sources: ${Array.from(distinctPrices).join(" vs ")}.`);
  }

  // Exact monetary check without silent foreign currency conversion
  let estimatedTotalLkr: string | null = null;
  if (extracted.unit_price && extracted.currency) {
    if (extracted.currency.toUpperCase() !== "LKR") {
      conflicts.push(
        `Foreign currency (${extracted.currency}) detected — silent conversion into simulated LKR is forbidden.`
      );
      nonCompliance.push(`Currency is ${extracted.currency}, not LKR.`);
    } else {
      const unitCents = parseLkrToCents(extracted.unit_price);
      const totalCents =
        unitCents !== null ? multiplyCentsByQuantity(unitCents, params.requirements.required_quantity) : null;
      const maxBudgetCents = parseLkrToCents(params.requirements.max_budget_lkr);
      if (totalCents !== null) {
        estimatedTotalLkr = formatCentsToLkr(totalCents);
        if (maxBudgetCents !== null && totalCents > maxBudgetCents) {
          nonCompliance.push(
            `Estimated total LKR ${estimatedTotalLkr} exceeds owner max simulated budget LKR ${formatCentsToLkr(maxBudgetCents)}.`
          );
        }
      }
    }
  }

  if (
    params.requirements.max_delivery_days !== null &&
    extracted.delivery_days !== null &&
    extracted.delivery_days > params.requirements.max_delivery_days
  ) {
    nonCompliance.push(
      `Advertised delivery (${extracted.delivery_days} days) exceeds deadline (${params.requirements.max_delivery_days} days).`
    );
  }

  // Newly discovered suppliers ALWAYS default to "unknown" eligibility unless server-verified
  const eligibilityStatus: EligibilityStatus = params.serverVerifiedEligibility ?? "unknown";
  const isConfirmedQuote = Boolean(params.confirmedQuoteId);
  const isEligibilityVerified = eligibilityStatus === "eligible";
  const isSettlementReady =
    isConfirmedQuote &&
    isEligibilityVerified &&
    Boolean(params.registeredPayeeAddress) &&
    Boolean(params.hasOwnerApproval) &&
    nonCompliance.length === 0 &&
    conflicts.length === 0;

  if (!isConfirmedQuote) {
    nonCompliance.push("Public web listing is unconfirmed — cannot settle without a confirmed quotation.");
  }
  if (!isEligibilityVerified) {
    nonCompliance.push(`Supplier eligibility is "${eligibilityStatus}" (not verified).`);
  }

  return {
    candidate_id: `sx-cand-${primary.evidence_id}`,
    procurement_id: primary.procurement_id,
    supplier_name: extracted.supplier_name,
    product_name: extracted.product_name,
    source_urls: Array.from(new Set(params.evidenceRecords.map((r) => r.final_url))),
    advertised_unit_price: extracted.unit_price,
    currency: extracted.currency,
    estimated_total_lkr: estimatedTotalLkr,
    delivery_days: extracted.delivery_days,
    eligibility_status: eligibilityStatus,
    classification: {
      discovered_supplier: true,
      advertised_price: extracted.price_status === "advertised",
      unconfirmed_quotation: !isConfirmedQuote,
      confirmed_quotation: isConfirmedQuote,
      eligibility_verified: isEligibilityVerified,
      settlement_ready: isSettlementReady,
    },
    missing_fields: Array.from(new Set(params.evidenceRecords.flatMap((r) => r.missing_fields))),
    conflicts,
    non_compliance_reasons: nonCompliance,
    retrieved_at: primary.retrieved_at,
    evidence_ids: params.evidenceRecords.map((r) => r.evidence_id),
  };
}

export interface SourceXSearchExecutor {
  searchPublicSuppliers(query: string): Promise<{
    allowed: boolean;
    reason_code?: string;
    hits: Array<{ title: string; link: string; snippet: string }>;
    retrieved_at: string;
    cached: boolean;
  }>;
  fetchPublicSource(url: string): Promise<{
    allowed: boolean;
    reason_code?: string;
    source?: SourceXRawSourceInput;
  }>;
}

export interface SourceXDiscoveryResult {
  queries_executed: string[];
  evidence: SourceXEvidenceRecord[];
  candidates: DiscoveredSupplierCandidate[];
  denied_operations: Array<{ operation: "SEARCH" | "FETCH"; target: string; reason_code: string }>;
  metrics: {
    iterations: number;
    queries_used: number;
    sources_retrieved: number;
    multimodal_docs_processed: number;
    tokens_used: number;
    latency_ms: number;
  };
}

/**
 * Bounded adaptive SourceX research pipeline (Plan -> Search -> Retrieve -> Extract -> Validate -> Classify).
 * Never retries denied gateway operations and enforces all iteration/query/source/multimodal/time bounds.
 */
export async function runSourceXDiscovery(
  deps: {
    executor: SourceXSearchExecutor;
    llmProvider?: LlmProvider | null;
    limits?: Partial<SourceXLimits>;
  },
  input: {
    procurementId: string;
    ownerScope: string;
    requirements: OwnerRequirements;
  }
): Promise<SourceXDiscoveryResult> {
  const startedAt = Date.now();
  const limits: SourceXLimits = { ...DEFAULT_SOURCEX_LIMITS, ...deps.limits };
  const plannedQueries = buildSourceXSearchQueries(input.requirements).slice(0, limits.maxQueries);

  const queriesExecuted: string[] = [];
  const rawRecords: SourceXEvidenceRecord[] = [];
  const denied: SourceXDiscoveryResult["denied_operations"] = [];

  let iterations = 0;
  let sourcesRetrieved = 0;
  let multimodalProcessed = 0;
  let tokensUsed = 0;
  const seenUrls = new Set<string>();

  for (const query of plannedQueries) {
    if (
      iterations >= limits.maxIterations ||
      queriesExecuted.length >= limits.maxQueries ||
      sourcesRetrieved >= limits.maxSources ||
      Date.now() - startedAt >= limits.maxDurationMs
    ) {
      break;
    }

    iterations += 1;
    queriesExecuted.push(query);

    const searchRes = await deps.executor.searchPublicSuppliers(query);
    if (!searchRes.allowed) {
      denied.push({ operation: "SEARCH", target: query, reason_code: searchRes.reason_code ?? "DENY" });
      continue; // Never retry a denied gateway decision
    }

    for (const hit of searchRes.hits) {
      if (
        sourcesRetrieved >= limits.maxSources ||
        Date.now() - startedAt >= limits.maxDurationMs
      ) {
        break;
      }
      const norm = hit.link.trim().toLowerCase();
      if (seenUrls.has(norm)) continue;
      seenUrls.add(norm);

      const fetchRes = await deps.executor.fetchPublicSource(hit.link);
      if (!fetchRes.allowed || !fetchRes.source) {
        denied.push({
          operation: "FETCH",
          target: hit.link,
          reason_code: fetchRes.reason_code ?? "FETCH_DENIED",
        });
        continue;
      }

      const isMultimodal =
        fetchRes.source.mime_type === "application/pdf" ||
        fetchRes.source.mime_type.startsWith("image/");
      if (isMultimodal && multimodalProcessed >= limits.maxMultimodalDocs) {
        continue;
      }
      if (isMultimodal) multimodalProcessed += 1;
      sourcesRetrieved += 1;

      const { record, tokensUsed: tok } = await extractSourceXEvidence({
        index: rawRecords.length + 1,
        procurementId: input.procurementId,
        ownerScope: input.ownerScope,
        source: {
          ...fetchRes.source,
          title: fetchRes.source.title ?? hit.title,
          freshness: searchRes.cached ? "cached" : "live",
        },
        llmProvider: deps.llmProvider,
      });
      tokensUsed += tok;
      rawRecords.push(record);
    }
  }

  const deduped = deduplicateSourceXEvidence(rawRecords);

  // Group evidence by normalized supplier_name to detect multi-source price conflicts
  const bySupplier = new Map<string, SourceXEvidenceRecord[]>();
  for (const r of deduped) {
    const key = r.extracted.supplier_name.trim().toLowerCase();
    const list = bySupplier.get(key) ?? [];
    list.push(r);
    bySupplier.set(key, list);
  }

  const candidates: DiscoveredSupplierCandidate[] = [];
  for (const group of bySupplier.values()) {
    candidates.push(
      classifyDiscoveredCandidate({
        evidenceRecords: group,
        requirements: input.requirements,
      })
    );
  }

  return {
    queries_executed: queriesExecuted,
    evidence: deduped,
    candidates,
    denied_operations: denied,
    metrics: {
      iterations,
      queries_used: queriesExecuted.length,
      sources_retrieved: sourcesRetrieved,
      multimodal_docs_processed: multimodalProcessed,
      tokens_used: tokensUsed,
      latency_ms: Date.now() - startedAt,
    },
  };
}

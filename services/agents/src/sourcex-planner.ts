// services/agents/src/sourcex-planner.ts — SourceX Research Planner & 6-Dimension Verifier (Phases D & E)
// Capability of the existing Procurement Agent (NO third agent).
// Security rules:
// - Never sends private budgets, internal business records, or credentials to external search.
// - Never upgrades discovered/advertised prices to confirmed or settlement-ready automatically.
// - Never converts foreign currencies silently into LKR.
// - Newly discovered suppliers always begin with eligibility_status: "unknown" and zero auto-scraped payee addresses.

import type { SourceXClaimEvidence, SupplierLifecycleStage } from "@seyvixa/shared";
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

export interface SourceXSearchOptions {
  location?: string | null;
  category?: string | null;
  deliveryRequirements?: string | null;
}

export interface DiscoveredSupplierCandidate {
  candidate_id: string;
  procurement_id: string;
  supplier_name: string;
  website: string | null;
  public_contact: string | null;
  product_name: string;
  product_description: string | null;
  source_urls: string[];
  advertised_unit_price: string | null;
  currency: string | null;
  estimated_total_lkr: string | null;
  availability_status: "in_stock" | "made_to_order" | "out_of_stock" | "unknown";
  delivery_days: number | null;
  location: string | null;
  content_sha256: string | null;
  freshness: "live" | "cached";
  price_status: "advertised" | "unconfirmed_quotation" | "confirmed_quotation" | "missing";
  eligibility_status: EligibilityStatus;
  lifecycle_stage: SupplierLifecycleStage;
  duplicate_sources_merged: number;
  injection_signal_detected: boolean;
  classification: EvidenceClassification;
  missing_fields: string[];
  conflicts: string[];
  non_compliance_reasons: string[];
  evidence_claims: SourceXClaimEvidence[];
  retrieved_at: string;
  evidence_ids: string[];
}

function stripPrivateTerms(raw: string): string {
  return raw
    .replace(/(?:LKR|Rs\.?|USD|EUR|GBP|ரூ\.?|රු\.?)\s*[0-9][0-9,]*(?:\.\d{1,2})?\s*(?:k|m|million)?/gi, " ")
    .replace(/\b(?:internal\s+budget|max\s+budget|budget\s*(?:cap|limit|range)?\s*[:=]?\s*[0-9,.kKmM\s-]*|under\s+[0-9][0-9,]*\s*(?:k|lkr|rs)?|payroll\.csv|confidential|secret|password|mnemonic|sva_\S+|svt_\S+)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Generates privacy-sanitized search queries from owner requirements in English, Tamil, or Sinhala.
 * Supports product/service name, quantity scale, Sri Lankan location, category, and delivery needs.
 * Never includes private budget figures, internal files, or credentials.
 */
export function buildSourceXSearchQueries(
  requirements: OwnerRequirements,
  options?: SourceXSearchOptions,
): string[] {
  const cleanItem = stripPrivateTerms(requirements.item_description).slice(0, 80);
  const coreTopic = cleanItem.length > 0 ? cleanItem : "wholesale commercial supplies";
  const specStr = requirements.specifications
    .slice(0, 2)
    .map((s) => stripPrivateTerms(s))
    .filter(Boolean)
    .join(" ");

  const rawLoc = stripPrivateTerms(options?.location ?? "").slice(0, 50);
  const location = rawLoc.length > 0 ? (rawLoc.toLowerCase().includes("sri lanka") ? rawLoc : `${rawLoc} Sri Lanka`) : "Sri Lanka";
  const category = stripPrivateTerms(options?.category ?? "").slice(0, 50);
  const deliveryHint =
    options?.deliveryRequirements && stripPrivateTerms(options.deliveryRequirements).length > 0
      ? stripPrivateTerms(options.deliveryRequirements).slice(0, 40)
      : requirements.max_delivery_days !== null && requirements.max_delivery_days <= 7
        ? "fast delivery in stock"
        : "";
  const volumeHint = requirements.required_quantity >= 20 ? "wholesale bulk" : "supplier";

  const queries = [
    `${coreTopic} ${volumeHint} supplier ${location}`.replace(/\s+/g, " ").trim(),
    `${coreTopic} ${category} ${specStr} price ${location}`.replace(/\s+/g, " ").trim(),
    `${coreTopic} ${deliveryHint} distributor ${location}`.replace(/\s+/g, " ").trim(),
  ].filter((q) => q.length > 0);

  return Array.from(new Set(queries)).slice(0, DEFAULT_SOURCEX_LIMITS.maxQueries);
}

/**
 * Deterministically derives the 6-stage Supplier Lifecycle Classification.
 * Discovered web suppliers can NEVER automatically upgrade to verified, quoted, or settlement-ready.
 */
export function deriveSupplierLifecycleStage(params: {
  hasPublicContactOrWebsite: boolean;
  serverVerifiedEligibility?: EligibilityStatus | "pending";
  hasConfirmedQuotation: boolean;
  isSettlementReady: boolean;
}): SupplierLifecycleStage {
  if (params.isSettlementReady) return "APPROVED_FOR_SETTLEMENT";
  if (params.hasConfirmedQuotation) return "QUOTATION_RECEIVED";
  if (params.serverVerifiedEligibility === "eligible") return "CREDENTIAL_VERIFIED";
  if (params.serverVerifiedEligibility === "pending") return "VERIFICATION_PENDING";
  if (params.hasPublicContactOrWebsite) return "CONTACT_AVAILABLE";
  return "DISCOVERED";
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

  const mergedWebsite =
    params.evidenceRecords.map((r) => r.extracted.website).find((w): w is string => Boolean(w)) ?? null;
  const mergedContact =
    params.evidenceRecords.map((r) => r.extracted.public_contact).find((c): c is string => Boolean(c)) ?? null;
  const mergedLocation =
    params.evidenceRecords.map((r) => r.extracted.location).find((l): l is string => Boolean(l)) ?? null;
  const mergedDescription =
    params.evidenceRecords.map((r) => r.extracted.product_description).find((d): d is string => Boolean(d)) ?? null;
  const mergedAvailability =
    params.evidenceRecords
      .map((r) => r.extracted.availability_status)
      .find((a) => a !== undefined && a !== "unknown") ?? "unknown";
  const anyInjection = params.evidenceRecords.some((r) => r.injection_signal_detected);
  if (anyInjection) {
    conflicts.push("Prompt-injection signal detected in untrusted supplier content; directives quarantined.");
  }

  const lifecycleStage = deriveSupplierLifecycleStage({
    hasPublicContactOrWebsite: Boolean(mergedContact || mergedWebsite),
    serverVerifiedEligibility: params.serverVerifiedEligibility,
    hasConfirmedQuotation: isConfirmedQuote,
    isSettlementReady,
  });

  const priceStatus: DiscoveredSupplierCandidate["price_status"] = isConfirmedQuote
    ? "confirmed_quotation"
    : extracted.price_status;

  return {
    candidate_id: `sx-cand-${primary.evidence_id}`,
    procurement_id: primary.procurement_id,
    supplier_name: extracted.supplier_name,
    website: mergedWebsite,
    public_contact: mergedContact,
    product_name: extracted.product_name,
    product_description: mergedDescription,
    source_urls: Array.from(new Set(params.evidenceRecords.map((r) => r.final_url))),
    advertised_unit_price: extracted.unit_price,
    currency: extracted.currency,
    estimated_total_lkr: estimatedTotalLkr,
    availability_status: mergedAvailability,
    delivery_days: extracted.delivery_days,
    location: mergedLocation,
    content_sha256: primary.content_sha256,
    freshness: primary.freshness,
    price_status: priceStatus,
    eligibility_status: eligibilityStatus,
    lifecycle_stage: lifecycleStage,
    duplicate_sources_merged: Math.max(0, params.evidenceRecords.length - 1),
    injection_signal_detected: anyInjection,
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
    evidence_claims: params.evidenceRecords.flatMap((r) => r.evidence_claims).slice(0, 30),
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
    searchOptions?: SourceXSearchOptions;
  }
): Promise<SourceXDiscoveryResult> {
  const startedAt = Date.now();
  const limits: SourceXLimits = { ...DEFAULT_SOURCEX_LIMITS, ...deps.limits };
  const plannedQueries = buildSourceXSearchQueries(input.requirements, input.searchOptions).slice(0, limits.maxQueries);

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

  // Group evidence by normalized domain OR normalized supplier name to merge duplicate supplier listings
  // and detect multi-source price conflicts.
  const normalizeSupplierNameKey = (name: string): string =>
    name
      .toLowerCase()
      .replace(/\b(?:pvt|private|ltd|limited|llc|inc|co|company)\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const extractDomainKey = (urlStr: string): string | null => {
    try {
      const host = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
      // Do not collapse distinct sellers hosted on generic marketplaces
      if (/(?:daraz\.lk|ikman\.lk|facebook\.com|instagram\.com|linkedin\.com|amazon\.|alibaba\.)/.test(host)) {
        return null;
      }
      return host;
    } catch {
      return null;
    }
  };

  const bySupplier = new Map<string, SourceXEvidenceRecord[]>();
  const domainToGroup = new Map<string, string>();
  for (const r of deduped) {
    const nameKey = normalizeSupplierNameKey(r.extracted.supplier_name) || r.evidence_id;
    const domainKey = extractDomainKey(r.final_url);
    let groupKey = nameKey;
    if (domainKey && domainToGroup.has(domainKey)) {
      groupKey = domainToGroup.get(domainKey)!;
    } else if (!bySupplier.has(nameKey) && domainKey) {
      domainToGroup.set(domainKey, nameKey);
    } else if (domainKey) {
      domainToGroup.set(domainKey, groupKey);
    }
    const list = bySupplier.get(groupKey) ?? [];
    list.push(r);
    bySupplier.set(groupKey, list);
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

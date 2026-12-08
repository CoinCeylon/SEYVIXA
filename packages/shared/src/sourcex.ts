// Shared Zod contracts for SourceX AI Live Supplier Intelligence (DP02)
import { z } from "zod";
import { idSchema } from "./primitives.ts";

export const SUPPLIER_LIFECYCLE_STAGES = [
  "DISCOVERED",
  "CONTACT_AVAILABLE",
  "VERIFICATION_PENDING",
  "CREDENTIAL_VERIFIED",
  "QUOTATION_RECEIVED",
  "APPROVED_FOR_SETTLEMENT",
] as const;

export const supplierLifecycleStageSchema = z.enum(SUPPLIER_LIFECYCLE_STAGES);
export type SupplierLifecycleStage = z.infer<typeof supplierLifecycleStageSchema>;

export const SOURCEX_SOURCE_MODES = [
  "serper_live",
  "serper_cached",
  "synthetic_fixture",
  "unavailable",
] as const;

export const sourceXSourceModeSchema = z.enum(SOURCEX_SOURCE_MODES);
export type SourceXSourceMode = z.infer<typeof sourceXSourceModeSchema>;

export const sourceXDiscoverRequestSchema = z
  .object({
    product_name: z.string().trim().min(2).max(160).optional(),
    quantity: z.number().int().positive().max(1_000_000).optional(),
    location: z.string().trim().min(2).max(100).optional(),
    category: z.string().trim().min(2).max(80).optional(),
    delivery_requirements: z.string().trim().max(160).optional(),
    max_delivery_days: z.number().int().positive().max(365).optional(),
    // Used ONLY for internal post-discovery comparison; NEVER sent in public search queries.
    budget_range_lkr: z.string().trim().max(80).optional(),
  })
  .strict();

export type SourceXDiscoverRequest = z.infer<typeof sourceXDiscoverRequestSchema>;

export const sourceXClaimEvidenceSchema = z
  .object({
    field: z.string().min(1).max(60),
    value: z.string().min(1).max(240),
    source_url: z.string().url().max(2048),
    excerpt: z.string().max(300),
    retrieved_at: z.string().min(1).max(64),
  })
  .strict();

export type SourceXClaimEvidence = z.infer<typeof sourceXClaimEvidenceSchema>;

export const sourceXEvidenceClassificationSchema = z
  .object({
    discovered_supplier: z.boolean(),
    advertised_price: z.boolean(),
    unconfirmed_quotation: z.boolean(),
    confirmed_quotation: z.boolean(),
    eligibility_verified: z.boolean(),
    settlement_ready: z.boolean(),
  })
  .strict();

export const sourceXCandidateSchema = z
  .object({
    candidate_id: z.string().min(1).max(120),
    procurement_id: z.string().min(1).max(120),
    supplier_name: z.string().min(1).max(200),
    website: z.string().max(300).nullable(),
    public_contact: z.string().max(200).nullable(),
    product_name: z.string().min(1).max(200),
    product_description: z.string().max(500).nullable(),
    advertised_unit_price: z.string().max(40).nullable(),
    currency: z.string().max(16).nullable(),
    estimated_total_lkr: z.string().max(40).nullable(),
    availability_status: z.enum(["in_stock", "made_to_order", "out_of_stock", "unknown"]),
    delivery_days: z.number().int().positive().nullable(),
    location: z.string().max(160).nullable(),
    source_urls: z.array(z.string().max(2048)).max(10),
    retrieved_at: z.string().min(1).max(64),
    content_sha256: z.string().max(128).nullable(),
    freshness: z.enum(["live", "cached", "synthetic"]),
    price_status: z.enum(["advertised", "unconfirmed_quotation", "confirmed_quotation", "missing"]),
    eligibility_status: z.string().min(1).max(40),
    lifecycle_stage: supplierLifecycleStageSchema,
    duplicate_sources_merged: z.number().int().nonnegative(),
    injection_signal_detected: z.boolean(),
    conflicts: z.array(z.string().max(300)).max(20),
    non_compliance_reasons: z.array(z.string().max(300)).max(20),
    missing_fields: z.array(z.string().max(80)).max(20),
    evidence_claims: z.array(sourceXClaimEvidenceSchema).max(30),
    classification: sourceXEvidenceClassificationSchema,
  })
  .strict();

export type SourceXCandidate = z.infer<typeof sourceXCandidateSchema>;

export const sourceXDeniedOperationSchema = z
  .object({
    operation: z.enum(["SEARCH", "FETCH"]),
    target: z.string().max(500),
    reason_code: z.string().min(1).max(120),
  })
  .strict();

export const sourceXSearchMetricsSchema = z
  .object({
    queries_used: z.number().int().nonnegative(),
    sources_retrieved: z.number().int().nonnegative(),
    duplicates_merged: z.number().int().nonnegative(),
    injection_signals: z.number().int().nonnegative(),
    latency_ms: z.number().int().nonnegative(),
  })
  .strict();

export const sourceXSearchRunSchema = z
  .object({
    id: idSchema,
    procurement_id: idSchema,
    owner_id: idSchema,
    status: z.enum(["SUCCEEDED", "PARTIAL", "FAILED"]),
    source_mode: sourceXSourceModeSchema,
    query_params: z.record(z.string(), z.unknown()),
    queries_executed: z.array(z.string().max(300)).max(20),
    candidates: z.array(sourceXCandidateSchema).max(50),
    denied_operations: z.array(sourceXDeniedOperationSchema).max(50),
    failure_reason: z.string().max(120).nullable(),
    failure_detail: z.string().max(500).nullable(),
    metrics: sourceXSearchMetricsSchema,
    created_at: z.string().min(1).max(64),
  })
  .strict();

export type SourceXSearchRun = z.infer<typeof sourceXSearchRunSchema>;

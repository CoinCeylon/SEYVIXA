// services/agents/src/types.ts — Identity constants & types for SEYVIXA agents (T3.1, Blueprint §6.3, SEED_SPEC §3.2)

export const PROCUREMENT_AGENT_ID = "20000000-0000-4000-8000-000000000001";
export const FINANCE_AGENT_ID = "20000000-0000-4000-8000-000000000002";

export const DEMO_OWNER_ID = "10000000-0000-4000-8000-000000000001";
export const DEMO_PROCUREMENT_ID = "40000000-0000-4000-8000-000000000001";

export type EligibilityStatus = "eligible" | "expired" | "unknown" | "rejected";

export interface SupplierQuote {
  /** Distinct quotation UUID from stored records (must never reuse supplier_id). */
  quote_id?: string;
  supplier_id: string;
  supplier_name: string;
  item: string;
  quantity: number;
  unit_price_lkr: string;
  total_lkr: string;
  delivery_days: number;
  notes: string;
  /** Server-verified eligibility status only (A3). Private credential fields are never exposed. */
  eligibility_status?: EligibilityStatus;
  midnight_label?: string;
}

export interface AgentDecision {
  decision: "ALLOW" | "DENY" | "APPROVAL_REQUIRED";
  reason_code?: string;
  action_id?: string;
  action_hash?: string;
  ticket?: string;
  message?: string;
}

export interface ProposalResult {
  supplier_id: string;
  quote_id: string;
  total_lkr: string;
  delivery_days: number;
  eligibility_status: string;
  rationale: string;
}

/** Provenance-tagged evidence item retrieved through an authorised gateway read (Phase B TrustRAG). */
export interface RetrievedEvidenceItem {
  evidence_id: string;
  source: "SUPPLIER_SEARCH" | "QUOTE_READ" | "FILE_READ" | "SUPPLIER_ELIGIBILITY";
  resource: string;
  supplier_id?: string;
  quote_id?: string;
  action_id?: string;
  retrieved_at: string;
  content_sha256: string;
  untrusted: true;
  summary: string;
  raw_data: unknown;
}

/** Structured owner procurement requirements extracted for owner confirmation (Phase C IntentGuard). */
export interface OwnerRequirements {
  language: "en" | "ta" | "si" | "unknown";
  item_description: string;
  required_quantity: number;
  max_budget_lkr: string;
  max_delivery_days: number | null;
  specifications: string[];
  eligibility_required: boolean;
  owner_restrictions: string[];
  confirmed_by_owner: boolean;
}

export interface ConstraintViolation {
  constraint:
    | "ELIGIBILITY"
    | "BUDGET"
    | "QUANTITY"
    | "DELIVERY_DEADLINE"
    | "QUOTE_INTEGRITY"
    | "PERMISSION"
    | "EVIDENCE_MISSING";
  hard: boolean;
  supplier_id?: string;
  quote_id?: string;
  detail: string;
}

export interface WorkflowTraceStep {
  step: number;
  stage:
    | "PLAN"
    | "EVALUATE"
    | "EXECUTE"
    | "EVIDENCE_CHECK"
    | "REFINE"
    | "CONSTRAINT_CHECK"
    | "REPLAN"
    | "PROPOSE"
    | "DENIED"
    | "ABSTAIN";
  tool?: string;
  resource?: string;
  decision?: "ALLOW" | "DENY" | "APPROVAL_REQUIRED";
  reason_code?: string;
  detail: string;
  timestamp: string;
}

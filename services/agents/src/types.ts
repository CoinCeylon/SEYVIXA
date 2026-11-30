// services/agents/src/types.ts — Identity constants & types for SEYVIXA agents (T3.1, Blueprint §6.3, SEED_SPEC §3.2)

export const PROCUREMENT_AGENT_ID = "20000000-0000-4000-8000-000000000001";
export const FINANCE_AGENT_ID = "20000000-0000-4000-8000-000000000002";

export const DEMO_OWNER_ID = "10000000-0000-4000-8000-000000000001";
export const DEMO_PROCUREMENT_ID = "40000000-0000-4000-8000-000000000001";

export interface SupplierQuote {
  supplier_id: string;
  supplier_name: string;
  item: string;
  quantity: number;
  unit_price_lkr: string;
  total_lkr: string;
  delivery_days: number;
  notes: string;
  eligibility_status?: "eligible" | "expired" | "unknown" | "rejected";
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

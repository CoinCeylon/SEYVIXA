// T4.1c, Blueprint 6.3, 9 item 4, decision D56 (draft): the JSON the Procurement Agent's model returns. It is a
// proposal only; the gateway decides permissions. Strict objects, so any extra key (agent_id, owner_id, a hash,
// a ticket) is rejected. procurement_id is not here: the agent code adds it, the model never supplies it.
import { z } from "zod";
import { idSchema, payloadLkrAmountSchema } from "./primitives.ts";

export const procurementProposalSchema = z.strictObject({
  supplier_id: idSchema,
  quote_id: idSchema,
  total_lkr: payloadLkrAmountSchema, // simulated LKR, exactly 2 decimals, never converted
  delivery_days: z.int().positive().max(365),
  // Copied from a tool result, or "unknown". The model never decides eligibility.
  eligibility_status: z.string().trim().min(1).max(64),
  rationale: z.string().trim().min(1).max(500),
});
export type ProcurementProposal = z.infer<typeof procurementProposalSchema>;

export const noProposalSchema = z.strictObject({
  no_proposal: z.literal(true),
  rationale: z.string().trim().min(1).max(500),
});
export type NoProposal = z.infer<typeof noProposalSchema>;

export const procurementAgentOutputSchema = z.union([procurementProposalSchema, noProposalSchema]);
export type ProcurementAgentOutput = z.infer<typeof procurementAgentOutputSchema>;

/** Eligibility values the Procurement Agent may copy from a tool result (see the agent prompt). */
export type AgentEligibilityStatus = "eligible" | "expired" | "rejected" | "unknown";

/**
 * Maps a supplier verification status (apps/api `supplier-verification-service`) to the agent's
 * eligibility value. Only `VERIFIED` is `eligible`; PENDING, MANUAL_REVIEW, UNVERIFIED, missing or
 * any unrecognised value is `unknown`. This is the manual KYB review result. It is NOT a Midnight
 * proof (Midnight is not wired into the workflow), so callers must label it that way.
 */
export function agentEligibilityFromVerification(status: string | null | undefined): AgentEligibilityStatus {
  switch (status) {
    case "VERIFIED":
      return "eligible";
    case "EXPIRED":
      return "expired";
    case "REJECTED":
      return "rejected";
    default:
      return "unknown";
  }
}

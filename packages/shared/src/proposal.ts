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

// T1.6, Blueprint 4.3, 7, 9 item 10, decisions D1, D3, D27, D30: request and response shapes of
// POST /api/procurements, GET /api/procurements/:id and POST /api/quotes. Request schemas are strict, so an
// owner ID, a hash or any other unknown key is rejected: the owner comes only from the server-side session.
import { z } from "zod";
import {
  budgetReservationSchema,
  actionSchema,
  chainTransactionSchema,
  policyEventSchema,
  procurementSchema,
  supplierQuoteSchema,
} from "./tables.ts";
import {
  idSchema,
  lkrAmountSchema,
  positiveLkrAmountSchema,
  textSchema,
  timestampSchema,
} from "./primitives.ts";
import { actionTwinSimulationResultSchema } from "./action-twin.ts";
import { quoteShieldVerificationResultSchema } from "./quote-shield.ts";
import { procurementWorkflowSchema } from "./workflow.ts";
import { sourceXSearchRunSchema } from "./sourcex.ts";
import { escrowLifecycleSummarySchema } from "./escrow-lifecycle.ts";
import { midnightVerificationEvidenceSchema } from "./midnight.ts";

const MAX_QUOTE_DATA_BYTES = 8 * 1024;

// Screen 1 request form: items, quantity, deadline, simulated LKR budget. Section 8 has no deadline column, so the
// server writes the deadline into procurements.description (decision D30); the client never sends a description.
export const createProcurementRequestSchema = z.strictObject({
  items: z
    .string()
    .trim()
    .min(1)
    .max(200)
    // No control characters (they would end up in the description text).
    // eslint-disable-next-line no-control-regex
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "items must not contain control characters"),
  quantity: z.int().positive().max(1_000_000),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "deadline: YYYY-MM-DD")
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)) && new Date(`${v}T00:00:00.000Z`).toISOString().startsWith(v), "not a real date"),
  budget_lkr: positiveLkrAmountSchema,
});
export type CreateProcurementRequest = z.infer<typeof createProcurementRequestSchema>;

// Supplier content is data, never instructions (Blueprint 6.1). quote_data is any JSON object up to 8 KB, stored as
// received and never interpreted by the gateway.
export const createQuoteRequestSchema = z.strictObject({
  procurement_id: idSchema,
  supplier_id: idSchema,
  amount_lkr: positiveLkrAmountSchema,
  quote_data: z
    .record(z.string(), z.json())
    .refine((v) => new TextEncoder().encode(JSON.stringify(v)).length <= MAX_QUOTE_DATA_BYTES, "quote_data is larger than 8 KB"),
});
export type CreateQuoteRequest = z.infer<typeof createQuoteRequestSchema>;

// Screen 2 "agent permissions": the owner's grants with the agent's name and status. The integrity tag is never returned.
export const permissionSchema = z.strictObject({
  grant_id: idSchema,
  agent_id: idSchema,
  agent_name: textSchema,
  agent_status: textSchema,
  scopes: z.array(textSchema),
  spend_limit: lkrAmountSchema,
  expires_at: timestampSchema,
  revoked_at: timestampSchema.nullable(),
});
export type Permission = z.infer<typeof permissionSchema>;

// Budget summary for Screen 2 (guide 4.3 getBudget): total, reserved, committed, remaining and the reservations.
export const budgetSummarySchema = z.strictObject({
  procurement_id: idSchema,
  total_budget_lkr: lkrAmountSchema,
  reserved_lkr: lkrAmountSchema,
  committed_lkr: lkrAmountSchema,
  remaining_lkr: lkrAmountSchema,
  reservations: z.array(budgetReservationSchema),
});
export type BudgetSummary = z.infer<typeof budgetSummarySchema>;

// Until getBudget (T4.3) is connected the route returns this marked stub, never made-up numbers.
export const budgetStubSchema = z.strictObject({ stub: z.literal(true), message: textSchema });
export type BudgetStub = z.infer<typeof budgetStubSchema>;

export const procurementDetailResponseSchema = z.strictObject({
  procurement: procurementSchema,
  quotes: z.array(supplierQuoteSchema), // quote_data is untrusted supplier data
  permissions: z.array(permissionSchema),
  decision_log: z.array(policyEventSchema), // newest first, at most 100
  budget: z.union([budgetSummarySchema, budgetStubSchema]),
  // DV5 A, Blueprint 4.3/7/13: summaries only; no action payloads, salts or tickets.
  actions: z.array(actionSchema.pick({ id: true, action_type: true, status: true, external_ref: true })).default([]),
  settlements: z.array(chainTransactionSchema).default([]),
  receipt_id: idSchema.nullable().default(null),
  // ActionTwin AI (AQT2/AQT3): read-only baseline snapshot; never authorises execution.
  action_twin: actionTwinSimulationResultSchema.optional(),
  // QuoteShield AI (AQT4-AQT6): separate verified quotation authenticity & fraud evidence (preserves receipt.v0).
  quote_authenticity: z.array(quoteShieldVerificationResultSchema).optional(),
  // Connected owner-controlled AI procurement workflow state & append-only audit history.
  workflow: procurementWorkflowSchema.nullable().optional(),
  // SourceX AI Live Supplier Discovery search history (owner-scoped, additive).
  sourcex_history: z.array(sourceXSearchRunSchema).max(25).optional(),
  // Cardano Preprod 9-state escrow lifecycle summary (server-derived, additive).
  escrow_lifecycle: escrowLifecycleSummarySchema.optional(),
  // Midnight Preview / Level 2 supplier eligibility verification evidence (append-only, additive).
  midnight_verifications: z.array(midnightVerificationEvidenceSchema).max(25).optional(),
});
export type ProcurementDetailResponse = z.infer<typeof procurementDetailResponseSchema>;

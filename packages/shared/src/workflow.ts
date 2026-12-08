// Connected Owner-Controlled AI Procurement Workflow shared contracts
// Connects all 6 frozen AI capabilities + Policy Gateway + BudgetGuard + Owner Approval + Escrow Prep + Receipt
// without redesigning frozen AI algorithms or introducing extra agents/screens.

import { z } from "zod";
import { idSchema, lkrAmountSchema, sha256HexSchema, textSchema, timestampSchema } from "./primitives.ts";

export const WORKFLOW_STATUSES = [
  "PENDING",
  "RUNNING",
  "AWAITING_OWNER_APPROVAL",
  "APPROVED",
  "REJECTED",
  "EXECUTING",
  "SETTLEMENT_PREPARED",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;
export const workflowStatusSchema = z.enum(WORKFLOW_STATUSES);
export type WorkflowStatus = z.infer<typeof workflowStatusSchema>;

export const WORKFLOW_STEPS = [
  "PROCUREMENT_CREATED",
  "INTENT_GUARD",
  "TRUST_RAG",
  "SOURCEX_DISCOVERY",
  "QUOTE_COLLECTION",
  "QUOTESHIELD_VERIFY",
  "FINANCE_EVALUATE",
  "BUDGET_RESERVE",
  "ACTION_TWIN_SIMULATE",
  "OWNER_REVIEW",
  "GATEWAY_EVALUATE",
  "ACTION_EXECUTE",
  "ESCROW_PREPARE",
  "RECEIPT_GENERATE",
] as const;
export const workflowStepSchema = z.enum(WORKFLOW_STEPS);
export type WorkflowStep = z.infer<typeof workflowStepSchema>;

export const WORKFLOW_EVENT_STATUSES = [
  "STARTED",
  "SUCCEEDED",
  "FAILED",
  "SKIPPED",
  "FALLBACK",
  "AWAITING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "RETRIED",
] as const;
export const workflowEventStatusSchema = z.enum(WORKFLOW_EVENT_STATUSES);
export type WorkflowEventStatus = z.infer<typeof workflowEventStatusSchema>;

export const workflowEventSchema = z.strictObject({
  id: idSchema,
  workflow_id: idSchema,
  procurement_id: idSchema,
  step_name: workflowStepSchema,
  agent_name: textSchema,
  status: workflowEventStatusSchema,
  attempt: z.int().positive(),
  detail: z.record(z.string(), z.json()),
  error_message: textSchema.nullable(),
  created_at: timestampSchema,
});
export type WorkflowEvent = z.infer<typeof workflowEventSchema>;

export const workflowStepSummarySchema = z.strictObject({
  step: workflowStepSchema,
  phase: z.enum(["PROPOSAL", "APPROVAL", "EXECUTION", "SETTLEMENT"]),
  label: textSchema,
  agent: textSchema,
  status: z.enum(["PENDING", "SUCCEEDED", "FAILED", "FALLBACK", "AWAITING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED"]),
  summary: textSchema,
});
export type WorkflowStepSummary = z.infer<typeof workflowStepSummarySchema>;

export const procurementWorkflowSchema = z.strictObject({
  id: idSchema,
  procurement_id: idSchema,
  status: workflowStatusSchema,
  current_step: workflowStepSchema,
  idempotency_key: textSchema.nullable(),
  selected_quote_id: idSchema.nullable(),
  selected_quote_revision: z.int().positive().nullable(),
  selected_quote_hash: sha256HexSchema.nullable(),
  selected_amount_lkr: lkrAmountSchema.nullable(),
  selected_recipient: textSchema.nullable(),
  reservation_id: idSchema.nullable(),
  proposal_action_id: idSchema.nullable(),
  escrow_action_id: idSchema.nullable(),
  receipt_id: idSchema.nullable(),
  last_error: textSchema.nullable(),
  state_snapshot: z.record(z.string(), z.json()),
  steps: z.array(workflowStepSummarySchema),
  events: z.array(workflowEventSchema),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});
export type ProcurementWorkflow = z.infer<typeof procurementWorkflowSchema>;

export const workflowControlRequestSchema = z.strictObject({
  action: z.enum(["start", "retry", "cancel", "approve", "reject"]),
  idempotency_key: textSchema.max(128).optional(),
  quote_id: idSchema.optional(),
  language: z.enum(["en", "ta", "si"]).optional(),
  reason: textSchema.max(300).optional(),
  // Optional explicit owner binding assertions on `approve` (verified server-side against stored quote)
  expected_quote_revision: z.int().positive().optional(),
  expected_quote_hash: sha256HexSchema.optional(),
  expected_amount_lkr: lkrAmountSchema.optional(),
  expected_recipient: textSchema.max(200).optional(),
});
export type WorkflowControlRequest = z.infer<typeof workflowControlRequestSchema>;

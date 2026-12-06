// ActionTwin AI shared contracts (AQT2, AQT3, Blueprint §6.2, §6.4, §6.5, §7 addendum, §14)
// Strictly read-only simulation & digital twin schemas — simulation outcomes are NEVER actual gateway ALLOW/DENY decisions.

import { z } from "zod";
import { ACTION_TYPES } from "./enums.ts";
import { idSchema, lkrAmountSchema, positiveLkrAmountSchema, sha256HexSchema, textSchema, timestampSchema } from "./primitives.ts";
import { quoteShieldVerificationResultSchema } from "./quote-shield.ts";

export const ACTION_TWIN_SNAPSHOT_TTL_MS = 120_000; // 120 seconds (AQT2)

export const ACTION_TWIN_OUTCOMES = [
  "WOULD_ALLOW",
  "WOULD_REQUIRE_APPROVAL",
  "WOULD_DENY",
  "INDETERMINATE",
] as const;
export const actionTwinOutcomeSchema = z.enum(ACTION_TWIN_OUTCOMES);
export type ActionTwinOutcome = z.infer<typeof actionTwinOutcomeSchema>;

export const ACTION_TWIN_CHECK_STATUSES = ["PASS", "FAIL", "WARN", "NOT_APPLICABLE"] as const;
export const actionTwinCheckStatusSchema = z.enum(ACTION_TWIN_CHECK_STATUSES);
export type ActionTwinCheckStatus = z.infer<typeof actionTwinCheckStatusSchema>;

export const ACTION_TWIN_ACTION_TYPES = [...ACTION_TYPES, "BUDGET_RESERVE"] as const;
export const actionTwinActionTypeSchema = z.enum(ACTION_TWIN_ACTION_TYPES);
export type ActionTwinActionType = z.infer<typeof actionTwinActionTypeSchema>;

export const ACTION_TWIN_LANGUAGES = ["en", "ta", "si"] as const;
export const actionTwinLanguageSchema = z.enum(ACTION_TWIN_LANGUAGES);
export type ActionTwinLanguage = z.infer<typeof actionTwinLanguageSchema>;

export const actionTwinWhatIfSchema = z.strictObject({
  quantity: z.int().positive().max(1_000_000).optional(),
  amount_lkr: positiveLkrAmountSchema.optional(),
  delivery_days: z.int().positive().max(365).optional(),
  supplier_id: idSchema.optional(),
  supplier_eligibility: z.enum(["eligible", "ineligible", "unknown"]).optional(),
  payee_address: textSchema.max(200).optional(),
  available_budget_lkr: lkrAmountSchema.optional(),
  agent_grant_revoked: z.boolean().optional(),
  agent_grant_expired: z.boolean().optional(),
  quote_expired: z.boolean().optional(),
  escrow_state: z.enum(["none", "locked", "released", "refunded"]).optional(),
  language: actionTwinLanguageSchema.optional(),
});
export type ActionTwinWhatIf = z.infer<typeof actionTwinWhatIfSchema>;

export const actionTwinSimulateRequestSchema = z.strictObject({
  procurement_id: idSchema,
  action_type: actionTwinActionTypeSchema,
  quote_id: idSchema.optional(),
  action_id: idSchema.optional(),
  agent_id: idSchema.optional(),
  language: actionTwinLanguageSchema.optional(),
  what_if: actionTwinWhatIfSchema.optional(),
});
export type ActionTwinSimulateRequest = z.infer<typeof actionTwinSimulateRequestSchema>;

export const actionTwinCheckSchema = z.strictObject({
  key: z.enum([
    "agent_authority",
    "resource_scope",
    "supplier_eligibility",
    "quotation_integrity",
    "budget_validation",
    "payee_binding",
    "approval_integrity",
    "escrow_conditions",
  ]),
  label: textSchema,
  status: actionTwinCheckStatusSchema,
  authority: z.enum(["DETERMINISTIC_SERVER", "HYPOTHETICAL_ASSUMPTION"]),
  reason_code: z.string().min(1).max(64).optional(),
  detail: textSchema,
});
export type ActionTwinCheck = z.infer<typeof actionTwinCheckSchema>;

export const actionTwinFinancialImpactSchema = z.strictObject({
  original_budget_lkr: lkrAmountSchema,
  committed_lkr: lkrAmountSchema,
  active_reservations_lkr: lkrAmountSchema,
  available_budget_lkr: lkrAmountSchema,
  proposed_expenditure_lkr: lkrAmountSchema,
  projected_remaining_lkr: lkrAmountSchema,
  utilisation_pct: z.number().min(0).max(1000),
  shortfall_lkr: lkrAmountSchema,
  existing_reservation_reused: z.boolean(),
  duplicate_reservation_warning: z.boolean(),
  budget_overflow: z.boolean(),
  concurrent_pressure_warning: z.boolean(),
  amount_changed_from_quote: z.boolean(),
  currency_label: z.literal("Simulated LKR budget — not real money"),
});
export type ActionTwinFinancialImpact = z.infer<typeof actionTwinFinancialImpactSchema>;

export const actionTwinTransactionPreviewSchema = z.strictObject({
  action_type: actionTwinActionTypeSchema,
  network: z.literal("preprod"),
  script_address: textSchema.nullable(),
  escrow_amount_tada: textSchema.nullable(),
  settlement_asset: z.literal("tADA"),
  buyer_key_hash: textSchema.nullable(),
  supplier_payee_address: textSchema.nullable(),
  supplier_key_hash: textSchema.nullable(),
  refund_deadline: textSchema.nullable(),
  approval_expiry: textSchema.nullable(),
  required_signer_key_hash: textSchema.nullable(),
  commitment_status: z.enum(["COMPUTABLE_AT_EVALUATE", "COMMITTED_IN_ACTION", "CONFIRMED_ON_CHAIN", "NOT_APPLICABLE"]),
  escrow_state: z.enum(["none", "pending_approval", "approved", "locked", "released", "refunded", "unknown"]),
  inspection_stage: z.enum(["EXPECTED_CONDITIONS", "INSPECTED_UNSIGNED", "CONFIRMED_ON_CHAIN"]),
  expected_conditions: z.array(textSchema),
  testnet_label: z.literal("Cardano testnet — test ADA has no monetary value"),
});
export type ActionTwinTransactionPreview = z.infer<typeof actionTwinTransactionPreviewSchema>;

export const actionTwinFieldDiffSchema = z.strictObject({
  field: textSchema,
  original_value: textSchema.nullable(),
  revised_value: textSchema.nullable(),
  material: z.boolean(),
});
export type ActionTwinFieldDiff = z.infer<typeof actionTwinFieldDiffSchema>;

export const actionTwinExplanationSchema = z.strictObject({
  language: actionTwinLanguageSchema,
  summary: textSchema,
  passed_summary: textSchema,
  failed_summary: textSchema,
  next_action: textSchema,
  source: z.enum(["deterministic_template", "gemini_live"]),
});
export type ActionTwinExplanation = z.infer<typeof actionTwinExplanationSchema>;

export const actionTwinPreviewContextSchema = z.strictObject({
  action_type: actionTwinActionTypeSchema,
  quote_id: idSchema.nullable(),
  action_id: idSchema.nullable(),
  supplier_id: idSchema.nullable(),
  supplier_name: textSchema.nullable(),
  item_description: textSchema.nullable(),
  quantity: z.int().nonnegative().nullable(),
});
export type ActionTwinPreviewContext = z.infer<typeof actionTwinPreviewContextSchema>;

export const actionTwinSimulationResultSchema = z.strictObject({
  simulation_id: idSchema,
  procurement_id: idSchema,
  action_hash: sha256HexSchema.nullable(),
  original_action_hash: sha256HexSchema.nullable(),
  evaluated_at: timestampSchema,
  snapshot_expires_at: timestampSchema,
  snapshot_ttl_seconds: z.literal(120),
  freshness_status: z.enum(["FRESH", "STALE"]),
  snapshot_fingerprint: sha256HexSchema,
  policy_version: textSchema,
  is_hypothetical: z.boolean(),
  simulation_mode: z.literal("READ_ONLY_PREVIEW"),
  simulation_outcome: actionTwinOutcomeSchema,
  context: actionTwinPreviewContextSchema,
  checks: z.array(actionTwinCheckSchema),
  reason_codes: z.array(z.string().min(1).max(64)),
  financial_impact: actionTwinFinancialImpactSchema,
  transaction_preview: actionTwinTransactionPreviewSchema,
  changed_fields: z.array(actionTwinFieldDiffSchema),
  requires_new_approval: z.boolean(),
  approval_status_note: textSchema,
  explanation: actionTwinExplanationSchema,
  quote_shield: quoteShieldVerificationResultSchema.nullable().optional(),
  limitations: z.array(textSchema),
});
export type ActionTwinSimulationResult = z.infer<typeof actionTwinSimulationResultSchema>;

// Shared Zod contracts for Cardano Preprod 9-State Escrow Lifecycle & Reconciliation (DP03)
import { z } from "zod";
import { idSchema } from "./primitives.ts";

export const ESCROW_LIFECYCLE_STATES = [
  "AWAITING_WALLET_CONNECTION",
  "AWAITING_BUYER_AUTHORIZATION",
  "TRANSACTION_SUBMITTED",
  "AWAITING_BLOCKCHAIN_CONFIRMATION",
  "ESCROW_LOCKED",
  "AWAITING_RELEASE_AUTHORIZATION",
  "RELEASED",
  "REFUNDED",
  "FAILED",
] as const;

export const escrowLifecycleStateSchema = z.enum(ESCROW_LIFECYCLE_STATES);
export type EscrowLifecycleState = z.infer<typeof escrowLifecycleStateSchema>;

export const escrowLifecycleSummarySchema = z
  .object({
    procurement_id: idSchema,
    state: escrowLifecycleStateSchema,
    network: z.literal("preprod"),
    script_address: z.string().max(160).nullable(),
    locked_amount_tada: z.string().max(40).nullable(),
    buyer_address: z.string().max(160).nullable(),
    supplier_payee_address: z.string().max(160).nullable(),
    lock_action_id: idSchema.nullable(),
    lock_tx_hash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    lock_explorer_url: z.string().url().max(256).nullable(),
    lock_utxo_ref: z.string().max(80).nullable(),
    settlement_action_id: idSchema.nullable(),
    settlement_kind: z.enum(["ESCROW_RELEASE", "ESCROW_REFUND"]).nullable(),
    settlement_tx_hash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    settlement_explorer_url: z.string().url().max(256).nullable(),
    confirmations: z.number().int().nonnegative().nullable(),
    block_height: z.number().int().nonnegative().nullable(),
    // Strictly true ONLY when confirmed against Cardano Preprod; wallet signature alone is never settlement proof.
    verified_on_chain: z.boolean(),
    reconciled_at: z.string().max(64).nullable(),
    failure_reason: z.string().max(200).nullable(),
  })
  .strict();

export type EscrowLifecycleSummary = z.infer<typeof escrowLifecycleSummarySchema>;

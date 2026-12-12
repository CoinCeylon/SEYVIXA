// T0.3b: gateway evaluate request and response (shape defined minimally, decision D29).
//
// Request: what the agent (or the owner session) asks for. It is strict at the top level, and the
// parameters object may not have a top-level key named agent_id, owner_id, action_hash, ticket,
// nonce or expiry (any letter case). Nested objects are not inspected: the gateway must never
// read identity, hash or ticket data from parameters. It takes the caller from the credential or session and computes every hash and ticket itself (Blueprint 6.1, 6.2, 6.5).
// Response: the Blueprint Section 6.2 example denial, plus the fields the evaluate description
// says are returned (action ID, action hash, single-use ticket).
import { z } from "zod";
import { actionTypeSchema, reasonCodeSchema } from "./enums.ts";
import { idSchema, sha256HexSchema, textSchema, timestampSchema } from "./primitives.ts";

// Keys an agent must never supply as a top-level key of parameters (compared in lower case). The gateway takes the caller from the
// credential or session and builds these itself.
export const RESERVED_PARAMETER_KEYS = [
  "agent_id",
  "owner_id",
  "action_hash",
  "ticket",
  "nonce",
  "expiry",
] as const;

export const gatewayRequestSchema = z.strictObject({
  tool: actionTypeSchema,
  resource: textSchema,
  parameters: z.record(z.string(), z.json()).superRefine((params, ctx) => {
    for (const key of Object.keys(params)) {
      if ((RESERVED_PARAMETER_KEYS as readonly string[]).includes(key.toLowerCase())) {
        ctx.addIssue({ code: "custom", message: `parameters must not contain "${key}"` });
      }
    }
  }),
});
export type GatewayRequest = z.infer<typeof gatewayRequestSchema>;

const allowResponseSchema = z.strictObject({
  decision: z.literal("ALLOW"),
  action_id: idSchema,
  action_hash: sha256HexSchema,
  ticket: textSchema, // short-lived, single-use
  ticket_expires_at: timestampSchema,
});

const approvalRequiredResponseSchema = z.strictObject({
  decision: z.literal("APPROVAL_REQUIRED"),
  action_id: idSchema,
  action_hash: sha256HexSchema,
  message: textSchema,
  // Public approval challenge parameters from the server-built action payload (never commitment_salt)
  // so Screen 2 CIP-30 signData signs the exact message `POST /api/approvals` verifies.
  approval_nonce: textSchema.optional(),
  approval_expires_at: timestampSchema.optional(),
});

// Matches the example denial in Blueprint Section 6.2.
const denyResponseSchema = z.strictObject({
  decision: z.literal("DENY"),
  reason_code: reasonCodeSchema,
  agent_id: textSchema,
  requested_resource: textSchema,
  message: textSchema,
  // 1C: present only when an owner-configured budget limit caused the denial (the reason code stays BUDGET_EXCEEDED).
  limit_source: z.literal("OWNER_CONFIGURED").optional(),
  limit_kind: z.enum(["MONTHLY", "PER_TRANSACTION"]).optional(),
});

export const gatewayResponseSchema = z.discriminatedUnion("decision", [
  allowResponseSchema,
  approvalRequiredResponseSchema,
  denyResponseSchema,
]);
export type GatewayResponse = z.infer<typeof gatewayResponseSchema>;

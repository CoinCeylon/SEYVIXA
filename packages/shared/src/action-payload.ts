// T0.3b, Blueprint Section 6.5 (Canonical action): the fields of the immutable action record that
// is canonicalised and hashed. Built by the server, never by an agent. The schema is strict, so a
// hash field, an agent-supplied field or an LKR-to-ADA conversion field is rejected. Amounts and
// times have one string form each (see primitives.ts), so equal values always give one hash.
import { z } from "zod";
import {
  idSchema,
  payloadLkrAmountSchema,
  payloadTadaAmountSchema,
  payloadTimestampSchema,
  textSchema,
} from "./primitives.ts";

export const actionItemSchema = z.strictObject({
  description: textSchema,
  quantity: z.int().positive(),
});

export const actionPayloadSchema = z.strictObject({
  procurement_id: idSchema,
  owner_id: idSchema,
  supplier_id: idSchema, // supplier/payee
  payee_address: textSchema, // supplier/payee: where the escrow pays out (see D29)
  items: z.array(actionItemSchema).min(1),
  total_lkr: payloadLkrAmountSchema, // simulated LKR total
  settlement_asset: z.literal("tADA"),
  escrow_amount_tada: payloadTadaAmountSchema, // fixed demo amount, a separate field, no conversion
  escrow_script_address: textSchema,
  refund_deadline: payloadTimestampSchema,
  expiry: payloadTimestampSchema,
  nonce: textSchema,
});
export type ActionPayload = z.infer<typeof actionPayloadSchema>;

// BC (decision D51 option A, drafted as D59): the stored payload of a read action (supplier search, quote read, file
// read). The server builds it from the stored procurement and the evaluated resource only. The resource carries every
// connector argument (quotes/<supplier id>, a file path, or suppliers/search), so no separate parameters field exists.
// The nonce makes two reads of the same resource two different actions with two different hashes.
export const READ_ACTION_TOOLS = ["SUPPLIER_SEARCH", "QUOTE_READ", "FILE_READ"] as const;
export const readActionPayloadSchema = z.strictObject({
  procurement_id: idSchema,
  owner_id: idSchema,
  tool: z.enum(READ_ACTION_TOOLS),
  resource: textSchema,
  nonce: textSchema,
  query: textSchema.max(300).optional(),
  url: textSchema.max(2048).optional(),
});
export type ReadActionPayload = z.infer<typeof readActionPayloadSchema>;

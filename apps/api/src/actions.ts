// T1.2b, Blueprint 6.2 and 6.5, decisions D2b, D15, D16, D29: the immutable action record.
// The server builds the canonical payload from stored rows and server configuration only, hashes it, and
// stores it. Nothing from the request becomes a payload value except which procurement and which stored
// quote (ids), and each id is checked against the owner. The agent never supplies a hash, an owner, a payee,
// an amount or a deadline. Nothing here logs.
import { randomBytes } from "node:crypto";
import {
  actionHash,
  actionPayloadSchema,
  canonicalize,
  idSchema,
  readActionPayloadSchema,
  type ActionType,
} from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";
import { loadValidGrant } from "./grants.ts";
import { POLICY_VERSION, toCents, type PolicyCaller } from "./policy.ts";
import { verifyStoredQuoteReadOnly } from "./quote-shield.ts";

// How long an approval request stays valid (the payload field `expiry`) and how far ahead the refund
// deadline is set. Fixed demo values (decisions in DECISIONS.md); change them by hand, not from a request.
export const APPROVAL_TTL_MS = 30 * 60 * 1000;
export const REFUND_DEADLINE_OFFSET_MS = 7 * 24 * 60 * 60 * 1000;

// Tools that create an action record. Read tools (search, quote read, file read; BC, D51 option A) store one too,
// already APPROVED, because the grant is their approval (D17).
export const READ_ACTION_TYPES = ["SUPPLIER_SEARCH", "QUOTE_READ", "FILE_READ"] as const;
export const RECORD_ACTION_TYPES = [
  "PROPOSE_PURCHASE",
  "ESCROW_LOCK",
  "ESCROW_RELEASE",
  "ESCROW_REFUND",
  ...READ_ACTION_TYPES,
] as const;

export function createsActionRecord(tool: string): boolean {
  return (RECORD_ACTION_TYPES as readonly string[]).includes(tool);
}

// Fixed demo escrow values from server configuration (never from a request). The escrow amount is a fixed
// demo value, not converted from LKR (Blueprint 6.5).
export type EscrowConfig = { scriptAddress: string; amountTada: string };

// The request is valid JSON but cannot build an action (unknown procurement, wrong owner, missing quote...).
// The route answers 400 and never says which check failed.
export class InvalidActionRequest extends Error {}

export type PreparedAction = {
  actionType: ActionType;
  procurementId: string;
  ownerId: string;
  canonicalPayload: string;
  actionHash: string;
  // Read actions have no on-chain commitment, so no salt.
  commitmentSalt: string | null;
  status: "PENDING_APPROVAL" | "APPROVED";
  reservationId: string | null;
  // QuoteShield AI (AQT5): immutable quote binding columns on actions (nullable for non-quote/legacy actions).
  quoteId?: string | null;
  quoteRevision?: number | null;
  quoteHash?: string | null;
};

type PrepareInput = {
  caller: PolicyCaller;
  tool: ActionType;
  // The evaluated resource name. Only read actions store it (BC).
  resource: string;
  // The grant key. A read action checks the owner's grant with it (BC).
  integrityKey: string;
  decision: "ALLOW" | "APPROVAL_REQUIRED";
  parameters: Record<string, unknown>;
};

// D15: APPROVAL_REQUIRED creates PENDING_APPROVAL; ALLOW without approval creates APPROVED.
const statusFor = (decision: PrepareInput["decision"]): PreparedAction["status"] =>
  decision === "APPROVAL_REQUIRED" ? "PENDING_APPROVAL" : "APPROVED";

const asId = (value: unknown): string => {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) throw new InvalidActionRequest();
  return parsed.data.toLowerCase();
};

export async function prepareAction(
  db: Queryable,
  input: PrepareInput,
  escrow: EscrowConfig | undefined,
  now: Date,
): Promise<PreparedAction> {
  if (input.tool === "ESCROW_RELEASE" || input.tool === "ESCROW_REFUND") {
    return prepareFromLock(db, input);
  }
  if ((READ_ACTION_TYPES as readonly string[]).includes(input.tool)) return prepareRead(db, input, now);
  return prepareFromQuote(db, input, escrow, now);
}

// BC (D51 option A): a read action. Only an agent asks for one. The procurement comes from parameters.procurement_id,
// the owner from the stored procurement, and the agent must hold a grant from that owner. The resource must have the
// shape its tool reads (suppliers/search, quotes/<supplier id>, or a file path). It becomes the only connector
// argument at execute. No reservation, no approval and no salt: nothing is spent and nothing goes on-chain.
const SUPPLIER_SEARCH_RESOURCE = "suppliers/search";
const SOURCEX_SEARCH_RESOURCE = "sourcex/search";
const SOURCEX_FETCH_RESOURCE = "sourcex/fetch";
const QUOTE_RESOURCE_PREFIX = "quotes/";

async function prepareRead(db: Queryable, input: PrepareInput, now: Date): Promise<PreparedAction> {
  if (input.caller.kind !== "agent") throw new InvalidActionRequest();
  const procurementId = asId(input.parameters.procurement_id);
  const procurement = await db.query("SELECT owner_id FROM procurements WHERE id = $1", [procurementId]);
  const ownerId = procurement.rows[0]?.owner_id as string | undefined;
  if (ownerId === undefined) throw new InvalidActionRequest();
  // The grant that the policy check enforced (the live one with the latest expiry) must be this owner's. A revoked or
  // expired grant of the owner, next to a live grant of someone else, is not a grant from this owner.
  const grant = await loadValidGrant(db, input.caller.agentId, input.integrityKey, now);
  if (!grant.ok || grant.grant.owner_id !== ownerId) throw new InvalidActionRequest();

  let sourcexQuery: string | undefined;
  let sourcexUrl: string | undefined;

  if (input.tool === "SUPPLIER_SEARCH") {
    if (input.resource === SUPPLIER_SEARCH_RESOURCE) {
      // Standard local supplier catalogue search.
    } else if (input.resource === SOURCEX_SEARCH_RESOURCE) {
      if (typeof input.parameters.query !== "string" || input.parameters.query.trim().length === 0 || input.parameters.query.length > 300) {
        throw new InvalidActionRequest();
      }
      sourcexQuery = input.parameters.query.trim();
    } else if (input.resource === SOURCEX_FETCH_RESOURCE) {
      if (typeof input.parameters.url !== "string" || !input.parameters.url.startsWith("https://") || input.parameters.url.length > 2048) {
        throw new InvalidActionRequest();
      }
      sourcexUrl = input.parameters.url;
    } else {
      throw new InvalidActionRequest();
    }
  }
  if (input.tool === "QUOTE_READ") {
    if (!input.resource.startsWith(QUOTE_RESOURCE_PREFIX)) throw new InvalidActionRequest();
    asId(input.resource.slice(QUOTE_RESOURCE_PREFIX.length));
  }

  const rawPayload: Record<string, unknown> = {
    procurement_id: procurementId,
    owner_id: ownerId,
    tool: input.tool,
    resource: input.resource,
    nonce: randomBytes(16).toString("hex"),
  };
  if (sourcexQuery !== undefined) rawPayload.query = sourcexQuery;
  if (sourcexUrl !== undefined) rawPayload.url = sourcexUrl;

  const payload = readActionPayloadSchema.safeParse(rawPayload);
  if (!payload.success) throw new InvalidActionRequest();
  return {
    actionType: input.tool,
    procurementId,
    ownerId,
    canonicalPayload: canonicalize(payload.data),
    actionHash: actionHash(payload.data),
    commitmentSalt: null,
    status: statusFor(input.decision),
    reservationId: null,
  };
}

// Release and refund act on a purchase that was locked. They copy the lock action's stored payload, hash and
// salt, so the hash the owner signed and the on-chain commitment stay the same. The lock must be the same
// owner's ESCROW_LOCK action.
async function prepareFromLock(db: Queryable, input: PrepareInput): Promise<PreparedAction> {
  if (input.caller.kind !== "owner") throw new InvalidActionRequest();
  const lockId = asId(input.parameters.action_id);
  const result = await db.query(
    "SELECT procurement_id, owner_id, canonical_payload, action_hash, commitment_salt FROM actions WHERE id = $1 AND action_type = 'ESCROW_LOCK'",
    [lockId],
  );
  const lock = result.rows[0];
  if (lock === undefined || lock.owner_id !== input.caller.ownerId) throw new InvalidActionRequest();
  return {
    actionType: input.tool,
    procurementId: lock.procurement_id as string,
    ownerId: lock.owner_id as string,
    canonicalPayload: lock.canonical_payload as string,
    actionHash: lock.action_hash as string,
    commitmentSalt: lock.commitment_salt as string,
    status: statusFor(input.decision),
    reservationId: null,
  };
}

async function prepareFromQuote(
  db: Queryable,
  input: PrepareInput,
  escrow: EscrowConfig | undefined,
  now: Date,
): Promise<PreparedAction> {
  const procurementId = asId(input.parameters.procurement_id);
  const quoteId = asId(input.parameters.quote_id);
  if (escrow === undefined) throw new Error("escrow configuration is missing");

  const result = await db.query(
    `SELECT p.owner_id, p.description AS procurement_description, q.supplier_id, q.amount::text AS amount, q.quote_data, s.payee_address
       FROM procurements p
       JOIN supplier_quotes q ON q.procurement_id = p.id
       JOIN suppliers s ON s.id = q.supplier_id
      WHERE p.id = $1 AND q.id = $2`,
    [procurementId, quoteId],
  );
  const row = result.rows[0];
  if (row === undefined) throw new InvalidActionRequest();
  // The owner comes from the session (owner caller) or from the stored procurement (agent caller). Either way
  // the procurement must belong to the owner who is acting or who granted the agent.
  const ownerId = row.owner_id as string;
  if (input.caller.kind === "owner" && input.caller.ownerId !== ownerId) throw new InvalidActionRequest();
  if (input.caller.kind === "agent") {
    // The grant that the policy check enforced (the live one with the latest expiry) must be this owner's. A revoked
    // or expired grant of the owner next to a live grant of someone else is not a grant from this owner.
    const grant = await loadValidGrant(db, input.caller.agentId, input.integrityKey, now);
    if (!grant.ok || grant.grant.owner_id !== ownerId) throw new InvalidActionRequest();
  }
  const amount = row.amount as string;
  // The spend limit was checked against parameters.total_lkr. The stored quote total must be that same amount,
  // otherwise the limit check and the record would disagree.
  if (input.tool === "PROPOSE_PURCHASE") {
    const claimed = input.parameters.total_lkr;
    if (typeof claimed !== "string" || toCents(claimed) !== toCents(amount)) throw new InvalidActionRequest();
  }
  const payee = row.payee_address;
  const data = row.quote_data as { item?: unknown; quantity?: unknown } | null;
  if (typeof payee !== "string" || payee === "" || data === null || typeof data !== "object") {
    throw new InvalidActionRequest();
  }

  // QuoteShield AI (AQT4/AQT5): verify signed quotation authenticity & bind (quote_id, quote_revision, quote_hash).
  // For QuoteShield-protected (signed) quotes, require live VERIFIED Ed25519 signature + explicit quote_revision & quote_hash binding.
  // Legacy unsigned quotes remain backwards-compatible unless caller explicitly supplies binding parameters.
  let expectedRevision: number | undefined;
  if (input.parameters.quote_revision !== undefined) {
    if (
      typeof input.parameters.quote_revision !== "number" ||
      !Number.isInteger(input.parameters.quote_revision) ||
      input.parameters.quote_revision < 1
    ) {
      throw new InvalidActionRequest();
    }
    expectedRevision = input.parameters.quote_revision;
  }
  let expectedQuoteHash: string | undefined;
  if (input.parameters.quote_hash !== undefined) {
    if (typeof input.parameters.quote_hash !== "string" || !/^[0-9a-f]{64}$/i.test(input.parameters.quote_hash)) {
      throw new InvalidActionRequest();
    }
    expectedQuoteHash = input.parameters.quote_hash.toLowerCase();
  }

  let boundQuoteRevision: number | null = null;
  let boundQuoteHash: string | null = null;
  const qs = await verifyStoredQuoteReadOnly(db, {
    quoteId,
    procurementId,
    expectedRevision,
    expectedQuoteHash,
    now,
  });
  if (qs === null) throw new InvalidActionRequest();
  // Prevent downgrade-to-unsigned bypass: if the quote is signed OR the supplier has an enrolled
  // QuoteShield signing key, require live VERIFIED Ed25519 signature + explicit (quote_revision, quote_hash) binding.
  if (qs.hasSignedRevision || qs.supplierHasEnrolledKey) {
    if (expectedRevision === undefined || expectedQuoteHash === undefined) {
      throw new InvalidActionRequest();
    }
    if (qs.result.status !== "VERIFIED" || !qs.bindingOk) {
      throw new InvalidActionRequest();
    }
    boundQuoteRevision = qs.result.revision_number;
    boundQuoteHash = qs.result.quote_hash;
  } else {
    if (!qs.bindingOk) throw new InvalidActionRequest();
    boundQuoteRevision = qs.result.revision_number;
    boundQuoteHash = qs.result.quote_hash;
  }

  // Fill a default only when the quote does not say. A value that is present but invalid (quantity 0, a negative or
  // fractional number, a blank item) is passed through unchanged so actionPayloadSchema rejects it with a 400.
  const itemDescription =
    data.item === undefined || data.item === null
      ? typeof row.procurement_description === "string" && row.procurement_description.trim() !== ""
        ? row.procurement_description.trim()
        : undefined
      : data.item;
  const itemQuantity = data.quantity === undefined || data.quantity === null ? 1 : data.quantity;

  const payload = actionPayloadSchema.safeParse({
    procurement_id: procurementId,
    owner_id: ownerId,
    supplier_id: row.supplier_id,
    payee_address: payee,
    items: [{ description: itemDescription, quantity: itemQuantity }],
    total_lkr: amount,
    settlement_asset: "tADA",
    escrow_amount_tada: escrow.amountTada,
    escrow_script_address: escrow.scriptAddress,
    refund_deadline: new Date(now.getTime() + REFUND_DEADLINE_OFFSET_MS).toISOString(),
    expiry: new Date(now.getTime() + APPROVAL_TTL_MS).toISOString(),
    nonce: randomBytes(16).toString("hex"),
  });
  if (!payload.success) throw new InvalidActionRequest();

  // D2b: bind the budget reservation made for this procurement and amount, if one exists and no action has
  // claimed it yet. No reservation is not an error here: execute revalidates it (decision D2).
  const reservation = await db.query(
    `SELECT r.id FROM budget_reservations r
      WHERE r.procurement_id = $1 AND r.status = 'RESERVED' AND r.amount = $2::numeric
        AND NOT EXISTS (SELECT 1 FROM actions a WHERE a.reservation_id = r.id)
      ORDER BY r.id LIMIT 1`,
    [procurementId, amount],
  );

  const canonicalPayload = canonicalize(payload.data);
  return {
    actionType: input.tool,
    procurementId,
    ownerId,
    canonicalPayload,
    actionHash: actionHash(payload.data),
    commitmentSalt: randomBytes(32).toString("hex"), // never goes on-chain
    status: statusFor(input.decision),
    reservationId: (reservation.rows[0]?.id as string | undefined) ?? null,
    quoteId,
    quoteRevision: boundQuoteRevision,
    quoteHash: boundQuoteHash,
  };
}

// One statement writes the action and its policy event together, so there is never an action without its audit
// row (or the reverse). The event stores the decision name as its reason code (decision D36).
export async function insertActionWithEvent(
  db: Queryable,
  action: PreparedAction,
  event: { agentId: string | null; tool: string; resource: string; decision: string },
  now: Date,
  // T1.2c: for an ALLOW, the binding tag and expiry of the execution ticket, written with the action.
  ticket?: { storedNonce: string; expiresAt: Date },
): Promise<string> {
  const result = await db.query(
    `WITH a AS (
       INSERT INTO actions (procurement_id, owner_id, action_type, canonical_payload, action_hash,
                            commitment_salt, status, reservation_id, policy_version, updated_at,
                            ticket_nonce, ticket_expires_at, quote_id, quote_revision, quote_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $14, $15, $16, $17, $18, $19)
       RETURNING id
     )
     INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id, action_id)
     SELECT $10::uuid, $11::text, $12::text, $12::text, $13::text, $1, a.id FROM a
     RETURNING action_id`,
    [
      action.procurementId,
      action.ownerId,
      action.actionType,
      action.canonicalPayload,
      action.actionHash,
      action.commitmentSalt,
      action.status,
      action.reservationId,
      POLICY_VERSION,
      event.agentId,
      event.tool,
      event.decision,
      event.resource,
      now,
      ticket?.storedNonce ?? null,
      ticket?.expiresAt ?? null,
      action.quoteId ?? null,
      action.quoteRevision ?? null,
      action.quoteHash ?? null,
    ],
  );
  return result.rows[0]!.action_id as string;
}

// T1.6, Blueprint 9 item 10, decision D27: the one place that reads and writes owner-scoped data. supplier_quotes and
// policy_events have no owner_id, so every query here joins procurements on owner_id. Every owner-scoped read and
// write of those tables goes through this file, so a missing filter cannot hide in a route. The owner id always
// comes from the server-side session. Nothing here logs.
import type { Procurement, SupplierQuote, Permission } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";

const iso = (value: unknown): string => (value as Date).toISOString();

export async function getOwnedProcurement(db: Queryable, ownerId: string, procurementId: string): Promise<Procurement | null> {
  const result = await db.query(
    "SELECT id, owner_id, description, budget::text AS budget, status FROM procurements WHERE id = $1 AND owner_id = $2",
    [procurementId, ownerId],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return { id: row.id as string, owner_id: row.owner_id as string, description: row.description as string, budget: row.budget as string, status: row.status as string };
}

// One statement writes the procurement and its audit row together, so a state change never exists without its
// audit row. The audit row is a policy_events row with the owner's action name (no agent).
export async function insertProcurement(
  db: Queryable,
  ownerId: string,
  input: { description: string; budget: string },
): Promise<Procurement> {
  const result = await db.query(
    `WITH p AS (
       INSERT INTO procurements (owner_id, description, budget, status)
       VALUES ($1, $2, $3::numeric, 'open')
       RETURNING id, owner_id, description, budget::text AS budget, status
     ), e AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id)
       SELECT NULL, 'PROCUREMENT_CREATE', 'ALLOW', 'ALLOW', 'procurements/' || p.id::text, p.id FROM p
     )
     SELECT id, owner_id, description, budget, status FROM p`,
    [ownerId, input.description, input.budget],
  );
  const row = result.rows[0]!;
  return { id: row.id as string, owner_id: row.owner_id as string, description: row.description as string, budget: row.budget as string, status: row.status as string };
}

export async function listQuotes(db: Queryable, ownerId: string, procurementId: string): Promise<SupplierQuote[]> {
  const result = await db.query(
    `SELECT q.id, q.procurement_id, q.supplier_id, q.amount::text AS amount, q.quote_data
       FROM supplier_quotes q JOIN procurements p ON p.id = q.procurement_id
      WHERE p.owner_id = $1 AND q.procurement_id = $2 ORDER BY q.id`,
    [ownerId, procurementId],
  );
  return result.rows.map((r) => ({
    id: r.id as string,
    procurement_id: r.procurement_id as string,
    supplier_id: r.supplier_id as string,
    amount: r.amount as string,
    quote_data: r.quote_data as SupplierQuote["quote_data"],
  }));
}

export async function supplierExists(db: Queryable, supplierId: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM suppliers WHERE id = $1", [supplierId])).rows.length === 1;
}

// Stores a quote only if the procurement belongs to the owner (the SELECT is the filter). Returns null otherwise.
// The audit row is written in the same statement.
export async function insertQuote(
  db: Queryable,
  ownerId: string,
  input: { procurementId: string; supplierId: string; amount: string; quoteData: unknown },
): Promise<SupplierQuote | null> {
  const result = await db.query(
    `WITH q AS (
       INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data)
       SELECT p.id, $3, $4::numeric, $5::jsonb FROM procurements p WHERE p.id = $2 AND p.owner_id = $1
       RETURNING id, procurement_id, supplier_id, amount::text AS amount, quote_data
     ), e AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id)
       SELECT NULL, 'QUOTE_STORE', 'ALLOW', 'ALLOW', 'quotes/' || q.supplier_id::text, q.procurement_id FROM q
     )
     SELECT id, procurement_id, supplier_id, amount, quote_data FROM q`,
    [ownerId, input.procurementId, input.supplierId, input.amount, JSON.stringify(input.quoteData)],
  );
  const r = result.rows[0];
  if (r === undefined) return null;
  return {
    id: r.id as string,
    procurement_id: r.procurement_id as string,
    supplier_id: r.supplier_id as string,
    amount: r.amount as string,
    quote_data: r.quote_data as SupplierQuote["quote_data"],
  };
}

// Screen 2 decision log for one procurement of this owner, newest first, at most 100 rows (decision D1, D27).
export async function listDecisionLog(db: Queryable, ownerId: string, procurementId: string) {
  const result = await db.query(
    `SELECT e.id, e.agent_id, e.action, e.decision, e.reason_code, e.created_at, e.procurement_id, e.action_id, e.resource
       FROM policy_events e JOIN procurements p ON p.id = e.procurement_id
      WHERE p.owner_id = $1 AND e.procurement_id = $2
      ORDER BY e.created_at DESC, e.id DESC LIMIT 100`,
    [ownerId, procurementId],
  );
  return result.rows.map((r) => ({
    id: r.id as string,
    agent_id: (r.agent_id as string | null) ?? null,
    action: r.action as string,
    decision: r.decision as "ALLOW" | "DENY" | "APPROVAL_REQUIRED",
    reason_code: r.reason_code as string,
    created_at: iso(r.created_at),
    procurement_id: (r.procurement_id as string | null) ?? null,
    action_id: (r.action_id as string | null) ?? null,
    resource: (r.resource as string | null) ?? null,
  }));
}

// Screen 2 agent permissions: this owner's grants only. The integrity tag is not selected.
export async function listPermissions(db: Queryable, ownerId: string): Promise<Permission[]> {
  const result = await db.query(
    `SELECT g.id AS grant_id, g.agent_id, a.name AS agent_name, a.status AS agent_status, g.scopes,
            g.spend_limit::text AS spend_limit, g.expires_at, g.revoked_at
       FROM agent_grants g JOIN agents a ON a.id = g.agent_id
      WHERE g.owner_id = $1 ORDER BY a.name, g.id`,
    [ownerId],
  );
  return result.rows.map((r) => ({
    grant_id: r.grant_id as string,
    agent_id: r.agent_id as string,
    agent_name: r.agent_name as string,
    agent_status: r.agent_status as string,
    scopes: r.scopes as string[],
    spend_limit: r.spend_limit as string,
    expires_at: iso(r.expires_at),
    revoked_at: r.revoked_at === null ? null : iso(r.revoked_at),
  }));
}

// T2.2, Blueprint 6.5: wallet registration challenges. challenges carries owner_id (D27), so every query filters on it.
export async function insertRegistrationChallenge(db: Queryable, ownerId: string, nonce: string, expiresAt: Date): Promise<void> {
  await db.query(
    "INSERT INTO challenges (purpose, owner_id, nonce, expires_at) VALUES ('wallet_registration', $1, $2, $3)",
    [ownerId, nonce, expiresAt],
  );
}

// The owner's newest challenge that is unused and not expired at "now". Null when there is none.
export async function findOpenRegistrationChallenge(
  db: Queryable,
  ownerId: string,
  now: Date,
): Promise<{ id: string; nonce: string; expires_at: Date } | null> {
  const result = await db.query(
    `SELECT id, nonce, expires_at FROM challenges
      WHERE owner_id = $1 AND purpose = 'wallet_registration' AND used_at IS NULL AND expires_at > $2
      ORDER BY expires_at DESC LIMIT 1`,
    [ownerId, now],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return { id: row.id as string, nonce: row.nonce as string, expires_at: row.expires_at as Date };
}

// One statement marks the challenge used, stores the key on the owner and writes the audit row. The challenge is
// consumed only if the owner has no wallet yet and the challenge is still open, so a lost race or a second
// registration changes nothing.
export async function completeWalletRegistration(
  db: Queryable,
  input: { ownerId: string; challengeId: string; now: Date; address: string; publicKey: string; keyHash: string },
): Promise<"OK" | "CHALLENGE_NOT_USABLE" | "ALREADY_REGISTERED"> {
  const result = await db.query(
    `WITH c AS (
       UPDATE challenges SET used_at = $3
        WHERE id = $2 AND owner_id = $1 AND purpose = 'wallet_registration' AND used_at IS NULL AND expires_at > $3
          AND EXISTS (SELECT 1 FROM users WHERE id = $1 AND payment_key_hash IS NULL)
        RETURNING id
     ), u AS (
       UPDATE users SET owner_address = $4, payment_pubkey = $5, payment_key_hash = $6
        WHERE id = $1 AND payment_key_hash IS NULL AND EXISTS (SELECT 1 FROM c)
        RETURNING id
     ), e AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource)
       SELECT NULL, 'WALLET_REGISTER', 'ALLOW', 'ALLOW', 'users/' || u.id::text FROM u
     )
     SELECT (SELECT count(*) FROM u)::int AS stored,
            EXISTS (SELECT 1 FROM users WHERE id = $1 AND payment_key_hash IS NOT NULL) AS registered`,
    [input.ownerId, input.challengeId, input.now, input.address, input.publicKey, input.keyHash],
  );
  const row = result.rows[0]!;
  if ((row.stored as number) === 1) return "OK";
  return row.registered === true ? "ALREADY_REGISTERED" : "CHALLENGE_NOT_USABLE";
}

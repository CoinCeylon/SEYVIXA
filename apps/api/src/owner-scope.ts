// T1.6, Blueprint 9 item 10, decision D27: the one place that reads and writes owner-scoped data. supplier_quotes and
// policy_events have no owner_id, so every query here joins procurements on owner_id. Every owner-scoped read and
// write of those tables goes through this file, so a missing filter cannot hide in a route. The owner id always
// comes from the server-side session. Nothing here logs.
import type { Procurement, SupplierQuote, Permission } from "@seyvixa/shared";
import type { Queryable } from "./agent-auth.ts";

const iso = (value: unknown): string => (value as Date).toISOString();

// DV5 A, Blueprint 4.3/7/9: each query independently binds the session owner and procurement.
export async function settlementSummary(db: Queryable, ownerId: string, procurementId: string) {
  const values = [ownerId, procurementId];
  const actions = await db.query(
    `SELECT a.id, a.action_type, a.status, a.external_ref FROM actions a
       JOIN procurements p ON p.id = a.procurement_id
      WHERE p.owner_id = $1 AND a.owner_id = $1 AND p.id = $2 ORDER BY a.updated_at, a.id`, values);
  const settlements = await db.query(
    `SELECT DISTINCT c.id, c.chain, c.network, c.kind, c.tx_hash, c.escrow_utxo_ref, c.action_commitment, c.status
       FROM chain_transactions c JOIN actions a ON a.external_ref = c.tx_hash
       JOIN procurements p ON p.id = a.procurement_id
      WHERE p.owner_id = $1 AND a.owner_id = $1 AND p.id = $2
        AND c.chain = 'cardano' AND c.network = 'preprod' AND c.kind = a.action_type
      ORDER BY c.id`, values);
  const receipt = await db.query(
    `SELECT r.id FROM receipts r JOIN procurements p ON p.id = r.procurement_id
      WHERE p.owner_id = $1 AND p.id = $2 AND r.view = 'verification'
      ORDER BY r.created_at DESC, r.id DESC LIMIT 1`, values);
  return { actions: actions.rows, settlements: settlements.rows, receipt_id: receipt.rows[0]?.id ?? null };
}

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

// EXECUTE_OUTCOME rows carry decision SUCCEEDED, FAILED or UNKNOWN, which the decision schema rejects, so both reads
// here keep only policy decisions.
// Screen 2 decision log for one procurement of this owner, newest first, at most 100 rows (decision D1, D27).
export async function listDecisionLog(db: Queryable, ownerId: string, procurementId: string) {
  const result = await db.query(
    `SELECT e.id, e.agent_id, e.action, e.decision, e.reason_code, e.created_at, e.procurement_id, e.action_id, e.resource
       FROM policy_events e JOIN procurements p ON p.id = e.procurement_id
      WHERE p.owner_id = $1 AND e.procurement_id = $2
        AND e.decision IN ('ALLOW', 'DENY', 'APPROVAL_REQUIRED')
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

// T5.5, Blueprint 6.6: midnight proof challenges bound to owner_id, procurement_id and supplier_id (D27).
export async function insertMidnightChallenge(
  db: Queryable,
  input: { ownerId: string; procurementId: string; supplierId: string; nonce: string; expiresAt: Date },
): Promise<string> {
  const result = await db.query(
    `INSERT INTO challenges (purpose, owner_id, procurement_id, supplier_id, nonce, expires_at)
     VALUES ('midnight_proof', $1, $2, $3, $4, $5)
     RETURNING id`,
    [input.ownerId, input.procurementId, input.supplierId, input.nonce, input.expiresAt],
  );
  return result.rows[0]!.id as string;
}

export async function findMidnightChallenge(
  db: Queryable,
  input: { challengeId: string; ownerId: string },
): Promise<{ id: string; nonce: string; procurement_id: string; supplier_id: string; expires_at: Date; used_at: Date | null } | null> {
  const result = await db.query(
    `SELECT id, nonce, procurement_id, supplier_id, expires_at, used_at FROM challenges
      WHERE id = $1 AND owner_id = $2 AND purpose = 'midnight_proof'`,
    [input.challengeId, input.ownerId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id as string,
    nonce: row.nonce as string,
    procurement_id: row.procurement_id as string,
    supplier_id: row.supplier_id as string,
    expires_at: row.expires_at as Date,
    used_at: (row.used_at as Date | null) ?? null,
  };
}

export async function consumeMidnightChallenge(
  db: Queryable,
  input: { challengeId: string; ownerId: string; now: Date },
): Promise<boolean> {
  const result = await db.query(
    `UPDATE challenges SET used_at = $3
      WHERE id = $1 AND owner_id = $2 AND purpose = 'midnight_proof' AND used_at IS NULL AND expires_at > $3
      RETURNING id`,
    [input.challengeId, input.ownerId, input.now],
  );
  return result.rows.length === 1;
}

// T2.3, Blueprint 6.2 and 6.5: approval of one exact action. actions carries owner_id (D27), so every query filters on it.
export type OwnedAction = {
  id: string;
  action_type: string;
  status: string;
  action_hash: string;
  canonical_payload: string;
  policy_version: string;
};

export async function getOwnedAction(db: Queryable, ownerId: string, actionId: string): Promise<OwnedAction | null> {
  const result = await db.query(
    "SELECT id, action_type, status, action_hash, canonical_payload, policy_version FROM actions WHERE id = $1 AND owner_id = $2",
    [actionId, ownerId],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id as string,
    action_type: row.action_type as string,
    status: row.status as string,
    action_hash: row.action_hash as string,
    canonical_payload: row.canonical_payload as string,
    policy_version: row.policy_version as string,
  };
}

export async function getOwnerWallet(
  db: Queryable,
  ownerId: string,
): Promise<{ owner_address: string; payment_pubkey: string; payment_key_hash: string } | null> {
  const result = await db.query("SELECT owner_address, payment_pubkey, payment_key_hash FROM users WHERE id = $1", [ownerId]);
  const row = result.rows[0];
  if (row === undefined || row.owner_address === null || row.payment_pubkey === null || row.payment_key_hash === null) return null;
  return {
    owner_address: row.owner_address as string,
    payment_pubkey: row.payment_pubkey as string,
    payment_key_hash: row.payment_key_hash as string,
  };
}

// One statement stores the approval, moves the action PENDING_APPROVAL to APPROVED, stores the ticket binding tag
// and writes the audit row. approvals.nonce is UNIQUE: ON CONFLICT DO NOTHING makes a reused nonce store nothing
// and change nothing (no error, so a surrounding transaction is not aborted). A second approval of the same
// action finds it no longer PENDING_APPROVAL and also changes nothing. Returns true when it stored the approval.
export async function recordApproval(
  db: Queryable,
  input: {
    ownerId: string;
    actionId: string;
    nonce: string;
    approvalExpiresAt: Date;
    signature: string;
    ticket: { storedNonce: string; expiresAt: Date };
    now: Date;
  },
): Promise<boolean> {
  const result = await db.query(
    `WITH ap AS (
       INSERT INTO approvals (action_hash, approver_id, expires_at, nonce, signature)
       SELECT action_hash, $2, $4, $3, $5 FROM actions
        WHERE id = $1 AND owner_id = $2 AND status = 'PENDING_APPROVAL' AND action_type = 'ESCROW_LOCK'
       ON CONFLICT (nonce) DO NOTHING
       RETURNING id
     ), a AS (
       UPDATE actions SET status = 'APPROVED', ticket_nonce = $6, ticket_expires_at = $7, updated_at = $8
        WHERE id = $1 AND owner_id = $2 AND status = 'PENDING_APPROVAL' AND EXISTS (SELECT 1 FROM ap)
        RETURNING id, procurement_id
     ), e AS (
       INSERT INTO policy_events (agent_id, action, decision, reason_code, resource, procurement_id, action_id)
       SELECT NULL, 'APPROVAL_SUBMIT', 'ALLOW', 'ALLOW', 'actions/' || a.id::text, a.procurement_id, a.id FROM a
     )
     SELECT count(*)::int AS stored FROM a`,
    [
      input.actionId,
      input.ownerId,
      input.nonce,
      input.approvalExpiresAt,
      input.signature,
      input.ticket.storedNonce,
      input.ticket.expiresAt,
      input.now,
    ],
  );
  return (result.rows[0]!.stored as number) === 1;
}

// T8.1 & T8.6 (DV2), Blueprint 6.8, decision D27: owner-scoped receipt generation inputs, storage, and lookup.
// `receipts` has no `owner_id`, so every lookup joins `procurements` on `p.owner_id = $1`.
export type StoredReceiptLockRow = {
  id: string;
  canonical_payload: string;
  action_hash: string;
  commitment_salt: string | null;
  external_ref: string | null;
};

export type StoredReceiptApprovalRow = {
  nonce: string;
  expires_at: string;
  signature: string;
};

export type StoredReceiptChainRow = {
  kind: string;
  tx_hash: string;
  escrow_utxo_ref: string | null;
  status: string;
};

export type StoredReceiptPolicyRow = {
  agent_name: string | null;
  action: string;
  decision: "ALLOW" | "DENY" | "APPROVAL_REQUIRED";
  resource: string | null;
  reason_code: string;
};

export type StoredReceiptMidnightRow = {
  challenge_id: string;
  supplier_id: string | null;
  used_at: string | null;
  tx_hash: string | null;
};

export type ReceiptGenerationRows = {
  procurement_id: string;
  owner_address: string | null;
  payment_pubkey: string | null;
  payment_key_hash: string | null;
  lock_action: StoredReceiptLockRow | null;
  approval: StoredReceiptApprovalRow | null;
  lock_chain_tx: StoredReceiptChainRow | null;
  settlement_action: { action_type: "ESCROW_RELEASE" | "ESCROW_REFUND"; external_ref: string | null } | null;
  settlement_chain_tx: StoredReceiptChainRow | null;
  policy_events: StoredReceiptPolicyRow[];
  midnight: StoredReceiptMidnightRow | null;
};

export async function loadReceiptGenerationRows(
  db: Queryable,
  ownerId: string,
  procurementId: string,
): Promise<ReceiptGenerationRows | null> {
  const proc = await db.query(
    "SELECT p.id, u.owner_address, u.payment_pubkey, u.payment_key_hash FROM procurements p JOIN users u ON u.id = p.owner_id WHERE p.id = $1 AND p.owner_id = $2",
    [procurementId, ownerId],
  );
  const pRow = proc.rows[0];
  if (pRow === undefined) return null;

  const lockActRes = await db.query(
    `SELECT id, canonical_payload, action_hash, commitment_salt, external_ref
       FROM actions
      WHERE procurement_id = $1 AND owner_id = $2 AND action_type = 'ESCROW_LOCK' AND status = 'SUCCEEDED'
      ORDER BY updated_at DESC LIMIT 1`,
    [procurementId, ownerId],
  );
  const lRow = lockActRes.rows[0];
  const lockAction: StoredReceiptLockRow | null =
    lRow === undefined
      ? null
      : {
          id: lRow.id as string,
          canonical_payload: lRow.canonical_payload as string,
          action_hash: lRow.action_hash as string,
          commitment_salt: (lRow.commitment_salt as string | null) ?? null,
          external_ref: (lRow.external_ref as string | null) ?? null,
        };

  let approval: StoredReceiptApprovalRow | null = null;
  let lockChainTx: StoredReceiptChainRow | null = null;
  if (lockAction !== null) {
    const appRes = await db.query(
      `SELECT nonce, expires_at, signature
         FROM approvals
        WHERE action_hash = $1 AND approver_id = $2
        ORDER BY expires_at DESC LIMIT 1`,
      [lockAction.action_hash, ownerId],
    );
    const aRow = appRes.rows[0];
    if (aRow !== undefined) {
      approval = {
        nonce: aRow.nonce as string,
        expires_at: iso(aRow.expires_at),
        signature: aRow.signature as string,
      };
    }

    if (lockAction.external_ref !== null) {
      const chainRes = await db.query(
        `SELECT kind, tx_hash, escrow_utxo_ref, status
           FROM chain_transactions
          WHERE chain = 'cardano' AND network = 'preprod' AND tx_hash = $1 AND kind = 'ESCROW_LOCK'
          LIMIT 1`,
        [lockAction.external_ref],
      );
      const cRow = chainRes.rows[0];
      if (cRow !== undefined) {
        lockChainTx = {
          kind: cRow.kind as string,
          tx_hash: cRow.tx_hash as string,
          escrow_utxo_ref: (cRow.escrow_utxo_ref as string | null) ?? null,
          status: cRow.status as string,
        };
      }
    }
  }

  const settleRes = await db.query(
    `SELECT action_type, external_ref
       FROM actions
      WHERE procurement_id = $1 AND owner_id = $2
        AND action_type IN ('ESCROW_RELEASE', 'ESCROW_REFUND')
        AND status = 'SUCCEEDED'
      ORDER BY updated_at DESC LIMIT 1`,
    [procurementId, ownerId],
  );
  const sRow = settleRes.rows[0];
  const settlementAction =
    sRow === undefined
      ? null
      : {
          action_type: sRow.action_type as "ESCROW_RELEASE" | "ESCROW_REFUND",
          external_ref: (sRow.external_ref as string | null) ?? null,
        };

  let settlementChainTx: StoredReceiptChainRow | null = null;
  if (settlementAction !== null && settlementAction.external_ref !== null) {
    const scRes = await db.query(
      `SELECT kind, tx_hash, escrow_utxo_ref, status
         FROM chain_transactions
        WHERE chain = 'cardano' AND network = 'preprod' AND tx_hash = $1 AND kind = $2
        LIMIT 1`,
      [settlementAction.external_ref, settlementAction.action_type],
    );
    const scRow = scRes.rows[0];
    if (scRow !== undefined) {
      settlementChainTx = {
        kind: scRow.kind as string,
        tx_hash: scRow.tx_hash as string,
        escrow_utxo_ref: (scRow.escrow_utxo_ref as string | null) ?? null,
        status: scRow.status as string,
      };
    }
  }

  const eventsRes = await db.query(
    `SELECT a.name AS agent_name, e.action, e.decision, e.resource, e.reason_code
       FROM policy_events e
       JOIN procurements p ON p.id = e.procurement_id
       LEFT JOIN agents a ON a.id = e.agent_id
      WHERE p.owner_id = $1 AND e.procurement_id = $2
        AND e.decision IN ('ALLOW', 'DENY', 'APPROVAL_REQUIRED')
      ORDER BY e.created_at ASC, e.id ASC`,
    [ownerId, procurementId],
  );
  const policyEvents: StoredReceiptPolicyRow[] = eventsRes.rows.map((r) => ({
    agent_name: (r.agent_name as string | null) ?? null,
    action: r.action as string,
    decision: r.decision as "ALLOW" | "DENY" | "APPROVAL_REQUIRED",
    resource: (r.resource as string | null) ?? null,
    reason_code: r.reason_code as string,
  }));

  const midRes = await db.query(
    `SELECT id, supplier_id, used_at
       FROM challenges
      WHERE procurement_id = $1 AND owner_id = $2 AND purpose = 'midnight_proof'
      ORDER BY expires_at DESC LIMIT 1`,
    [procurementId, ownerId],
  );
  const mRow = midRes.rows[0];
  let midnight: StoredReceiptMidnightRow | null = null;
  if (mRow !== undefined) {
    midnight = {
      challenge_id: mRow.id as string,
      supplier_id: (mRow.supplier_id as string | null) ?? null,
      used_at: mRow.used_at === null || mRow.used_at === undefined ? null : iso(mRow.used_at),
      tx_hash: null,
    };
  }

  return {
    procurement_id: pRow.id as string,
    owner_address: (pRow.owner_address as string | null) ?? null,
    payment_pubkey: (pRow.payment_pubkey as string | null) ?? null,
    payment_key_hash: (pRow.payment_key_hash as string | null) ?? null,
    lock_action: lockAction,
    approval,
    lock_chain_tx: lockChainTx,
    settlement_action: settlementAction,
    settlement_chain_tx: settlementChainTx,
    policy_events: policyEvents,
    midnight,
  };
}

export async function insertSignedReceipt(
  db: Queryable,
  input: {
    id: string;
    ownerId: string;
    procurementId: string;
    view: "full" | "verification";
    canonicalPayload: string;
    signature: string;
    keyId: string;
    createdAt: Date;
  },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO receipts (id, view, payload, signature, key_id, created_at, procurement_id)
     SELECT $1, $4, $5, $6, $7, $8, p.id
       FROM procurements p
      WHERE p.id = $3 AND p.owner_id = $2
     RETURNING id`,
    [
      input.id,
      input.ownerId,
      input.procurementId,
      input.view,
      input.canonicalPayload,
      input.signature,
      input.keyId,
      input.createdAt,
    ],
  );
  return result.rows.length === 1;
}

export async function getOwnedReceipt(
  db: Queryable,
  ownerId: string,
  receiptId: string,
): Promise<{
  id: string;
  view: string;
  payload: string;
  signature: string;
  key_id: string;
  created_at: string;
  procurement_id: string;
} | null> {
  const result = await db.query(
    `SELECT r.id, r.view, r.payload, r.signature, r.key_id, r.created_at, r.procurement_id
       FROM receipts r
       JOIN procurements p ON p.id = r.procurement_id
      WHERE r.id = $1 AND p.owner_id = $2`,
    [receiptId, ownerId],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id as string,
    view: row.view as string,
    payload: row.payload as string,
    signature: row.signature as string,
    key_id: row.key_id as string,
    created_at: iso(row.created_at),
    procurement_id: row.procurement_id as string,
  };
}

/**
 * Owner-scoped lookup for the latest stored receipt of a given view (`"full"` or `"verification"`)
 * for a procurement (D27). Used by `ensureSettlementReceipts` to guarantee idempotent receipt generation.
 */
export async function findLatestOwnedReceiptByView(
  db: Queryable,
  ownerId: string,
  procurementId: string,
  view: "full" | "verification",
): Promise<{
  id: string;
  view: string;
  payload: string;
  signature: string;
  key_id: string;
  created_at: string;
  procurement_id: string;
} | null> {
  const result = await db.query(
    `SELECT r.id, r.view, r.payload, r.signature, r.key_id, r.created_at, r.procurement_id
       FROM receipts r
       JOIN procurements p ON p.id = r.procurement_id
      WHERE p.owner_id = $1 AND r.procurement_id = $2 AND r.view = $3
      ORDER BY r.created_at DESC, r.id DESC LIMIT 1`,
    [ownerId, procurementId, view],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id as string,
    view: row.view as string,
    payload: row.payload as string,
    signature: row.signature as string,
    key_id: row.key_id as string,
    created_at: iso(row.created_at),
    procurement_id: row.procurement_id as string,
  };
}

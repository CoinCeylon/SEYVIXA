// Workstream 1 — Committed-DB Multi-Connection PostgreSQL Concurrency Tests
// Lives in apps/api/committed-tests/ so parallel src/**/*.test.ts row-count checks are unaffected.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import pg from "pg";
import { claimExclusiveSettlementSlot } from "../src/refund-lifecycle.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

describe("WS1 — Multi-Connection PostgreSQL Concurrency (Double-Refund & Release-vs-Refund)", () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const runTx = poolTransaction(pool);
  const cleanupIds: { userIds: string[]; procIds: string[] } = {
    userIds: [],
    procIds: [],
  };

  after(async () => {
    try {
      for (const pid of cleanupIds.procIds) {
        await pool.query("DELETE FROM actions WHERE procurement_id = $1", [pid]);
        await pool.query("DELETE FROM procurements WHERE id = $1", [pid]);
      }
      for (const uid of cleanupIds.userIds) {
        await pool.query("DELETE FROM users WHERE id = $1", [uid]);
      }
    } finally {
      await pool.end();
    }
  });

  async function seedTwoSettlementActions(
    typeA: "ESCROW_RELEASE" | "ESCROW_REFUND",
    typeB: "ESCROW_RELEASE" | "ESCROW_REFUND",
  ) {
    const ownerId = randomUUID();
    const procId = randomUUID();
    const actionA = randomUUID();
    const actionB = randomUUID();
    cleanupIds.userIds.push(ownerId);
    cleanupIds.procIds.push(procId);

    await pool.query(
      `INSERT INTO users (id, name, role) VALUES ($1, 'WS1 Concurrency Owner', 'owner')`,
      [ownerId],
    );
    await pool.query(
      `INSERT INTO procurements (id, owner_id, description, budget, status)
       VALUES ($1, $2, 'WS1 concurrency test', 50000.00, 'OPEN')`,
      [procId, ownerId],
    );
    for (const [id, type, hashChar] of [
      [actionA, typeA, "1"],
      [actionB, typeB, "2"],
    ] as const) {
      await pool.query(
        `INSERT INTO actions
           (id, owner_id, procurement_id, action_type, status, canonical_payload, action_hash, commitment_salt, policy_version)
         VALUES ($1, $2, $3, $4, 'APPROVED', '{}', $5, $6, 'policy-v1')`,
        [id, ownerId, procId, type, hashChar.repeat(64), "s".repeat(64)],
      );
    }
    return { procId, actionA, actionB };
  }

  it("blocks simultaneous double-refund race across two independent PostgreSQL connections (exact 1 wins)", async () => {
    const { procId, actionA, actionB } = await seedTwoSettlementActions("ESCROW_REFUND", "ESCROW_REFUND");

    const attempt = (actionId: string) =>
      runTx(async (tx) => {
        const claim = await claimExclusiveSettlementSlot(tx, {
          procurementId: procId,
          actionId,
          actionType: "ESCROW_REFUND",
        });
        if (!claim.ok) return claim;
        await tx.query(`UPDATE actions SET status = 'EXECUTING' WHERE id = $1`, [actionId]);
        return { ok: true as const, actionId };
      });

    const [r1, r2] = await Promise.all([attempt(actionA), attempt(actionB)]);
    const wins = [r1, r2].filter((r) => r.ok);
    const losses = [r1, r2].filter((r) => !r.ok);
    assert.equal(wins.length, 1, "Exactly one refund must win the row lock");
    assert.equal(losses.length, 1, "Competing double-refund must be rejected");
    if (!losses[0]!.ok) {
      assert.equal(losses[0]!.conflictType, "DOUBLE_REFUND");
    }
  });

  it("blocks simultaneous release-vs-refund race across two independent PostgreSQL connections (exact 1 wins)", async () => {
    const { procId, actionA, actionB } = await seedTwoSettlementActions("ESCROW_RELEASE", "ESCROW_REFUND");

    const attempt = (actionId: string, actionType: "ESCROW_RELEASE" | "ESCROW_REFUND") =>
      runTx(async (tx) => {
        const claim = await claimExclusiveSettlementSlot(tx, {
          procurementId: procId,
          actionId,
          actionType,
        });
        if (!claim.ok) return claim;
        await tx.query(`UPDATE actions SET status = 'EXECUTING' WHERE id = $1`, [actionId]);
        return { ok: true as const, actionId, actionType };
      });

    const [r1, r2] = await Promise.all([
      attempt(actionA, "ESCROW_RELEASE"),
      attempt(actionB, "ESCROW_REFUND"),
    ]);
    const wins = [r1, r2].filter((r) => r.ok);
    const losses = [r1, r2].filter((r) => !r.ok);
    assert.equal(wins.length, 1, "Exactly one settlement (release OR refund) must win");
    assert.equal(losses.length, 1, "Competing settlement must fail cleanly");
  });
});

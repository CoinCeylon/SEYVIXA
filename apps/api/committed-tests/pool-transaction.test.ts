// B1 tests: the production pooled transaction (bundle BB). Unlike the other API tests this one commits real rows on
// separate connections, because row locks only matter between connections. Every row is created under a unique owner
// and removed at the end. Real Postgres, no fake.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { createAgent } from "../src/agent-auth.ts";
import { buildApp } from "../src/app.ts";
import { createGrant } from "../src/grants.ts";
import { poolTransaction } from "../src/pool-transaction.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const KEY = "test-grant-key-not-a-secret";
const OWNER_LOGIN = { login: "demo-owner-test", password: "a-test-password-123" };
const ESCROW = { scriptAddress: "addr_test1wr0slpaxzct7xmln7m0fg3vklf33jkqw4x0fzxze5z473hgyk5pf0", amountTada: "5.000000" };
const PAYEE = "addr_test1vz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzerspjrlsz";

let pool: InstanceType<typeof pg.Pool>;
const ids: { owner?: string; agent?: string; supplier?: string; procurement?: string } = {};

const one = async (sql: string, values: unknown[]): Promise<string> => (await pool.query(sql, values)).rows[0]!.id as string;

before(async () => {
  pool = new pg.Pool({ connectionString: databaseUrl });
});

after(async () => {
  const { owner, agent, supplier, procurement } = ids;
  if (procurement !== undefined) {
    await pool.query("DELETE FROM policy_events WHERE procurement_id = $1 OR agent_id = $2", [procurement, agent ?? null]);
    await pool.query("DELETE FROM actions WHERE procurement_id = $1", [procurement]);
    await pool.query("DELETE FROM budget_reservations WHERE procurement_id = $1", [procurement]);
    await pool.query("DELETE FROM supplier_quotes WHERE procurement_id = $1", [procurement]);
    await pool.query("DELETE FROM procurements WHERE id = $1", [procurement]);
  }
  if (agent !== undefined) {
    await pool.query("DELETE FROM agent_grants WHERE agent_id = $1", [agent]);
    await pool.query("DELETE FROM agents WHERE id = $1", [agent]);
  }
  if (supplier !== undefined) await pool.query("DELETE FROM suppliers WHERE id = $1", [supplier]);
  if (owner !== undefined) await pool.query("DELETE FROM users WHERE id = $1", [owner]);
  await pool.end();
});

describe("poolTransaction", () => {
  test("commits on success and rolls back when the function throws", async () => {
    const transaction = poolTransaction(pool);
    ids.owner = await transaction(async (tx) => (await tx.query("INSERT INTO users (name, role) VALUES ('Pool Owner', 'owner') RETURNING id", [])).rows[0]!.id as string);
    assert.equal((await pool.query("SELECT 1 FROM users WHERE id = $1", [ids.owner])).rows.length, 1);
    await assert.rejects(
      transaction(async (tx) => {
        await tx.query("UPDATE users SET name = 'Changed' WHERE id = $1", [ids.owner]);
        throw new Error("boom");
      }),
      /boom/,
    );
    assert.equal((await pool.query("SELECT name FROM users WHERE id = $1", [ids.owner])).rows[0]!.name, "Pool Owner");
  });

  test("two concurrent executes of one ticket on two connections: exactly one wins, the other is TICKET_USED, one effect", async () => {
    const owner = ids.owner!;
    const agent = await createAgent(pool, { name: "Pool Agent" });
    ids.agent = agent.id;
    await createGrant(
      pool,
      {
        ownerId: owner,
        agentId: agent.id,
        scopes: ["proposal:prepare", "resource:quotes/*"],
        spendLimit: "120000.00",
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        issuer: "seyvixa-seed",
      },
      KEY,
    );
    ids.supplier = await one("INSERT INTO suppliers (name, payee_address) VALUES ('Pool Supplier', $1) RETURNING id", [PAYEE]);
    ids.procurement = await one("INSERT INTO procurements (owner_id, description, budget, status) VALUES ($1, 'Linen', 150000.00, 'OPEN') RETURNING id", [owner]);
    const quote = await one(
      "INSERT INTO supplier_quotes (procurement_id, supplier_id, amount, quote_data) VALUES ($1, $2, 70000.00, $3) RETURNING id",
      [ids.procurement, ids.supplier, JSON.stringify({ item: "Cotton bed linen sets", quantity: 10 })],
    );
    const reservation = await one(
      "INSERT INTO budget_reservations (procurement_id, agent_id, amount, status, idempotency_key) VALUES ($1, $2, 70000.00, 'RESERVED', $3) RETURNING id",
      [ids.procurement, agent.id, `pool-test-${Date.now()}`],
    );

    let effects = 0;
    const app = buildApp({
      db: pool,
      ownerLogin: OWNER_LOGIN,
      ownerId: owner,
      integrityKey: KEY,
      escrow: ESCROW,
      logger: false,
      transaction: poolTransaction(pool),
      // The external effect. A slow executor widens the window in which both requests are in flight.
      executors: {
        PROPOSE_PURCHASE: async () => {
          effects += 1;
          await new Promise((resolve) => setTimeout(resolve, 150));
          return { outcome: "SUCCEEDED" };
        },
      },
    });
    const headers = { authorization: `Bearer ${agent.token}` };
    const evaluated = await app.inject({
      method: "POST",
      url: "/api/actions/evaluate",
      payload: { tool: "PROPOSE_PURCHASE", resource: `quotes/${ids.supplier}`, parameters: { procurement_id: ids.procurement, quote_id: quote, total_lkr: "70000.00" } },
      headers,
    });
    assert.equal(evaluated.statusCode, 200, evaluated.body);
    const body = { action_id: evaluated.json().action_id, ticket: evaluated.json().ticket };

    const results = await Promise.all([0, 1, 2, 3].map(() => app.inject({ method: "POST", url: "/api/actions/execute", payload: body, headers })));
    const winners = results.filter((r) => r.statusCode === 200);
    const losers = results.filter((r) => r.statusCode !== 200);
    assert.equal(winners.length, 1, results.map((r) => r.body).join(" | "));
    assert.equal(winners[0]!.json().status, "SUCCEEDED");
    for (const loser of losers) assert.equal(loser.json().error, "TICKET_USED");
    assert.equal(effects, 1);
    const stored = (await pool.query("SELECT status FROM actions WHERE id = $1", [body.action_id])).rows[0]!;
    assert.equal(stored.status, "SUCCEEDED");
    assert.equal((await pool.query("SELECT status FROM budget_reservations WHERE id = $1", [reservation])).rows[0]!.status, "COMMITTED");
    await app.close();
  });
});

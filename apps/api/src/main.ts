// B2 (bundle BB): starts the gateway API. `pnpm --filter @seyvixa/api start` (reads ../../.env). It refuses to start
// on a missing or placeholder value, checks that every migration has been applied, builds the real wiring
// (pooled transactions, budget guard, chain port, escrow settings) and then decides any escrow action that an
// earlier run left EXECUTING or UNKNOWN (T1.3c). Nothing here logs a secret, a ticket or a signed transaction.
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import { createBudgetGuard } from "@seyvixa/budget";
import { BlockfrostProvider, getTxStatus, submitTx } from "@seyvixa/chain";
import { buildApp } from "./app.ts";
import { reconcileOpenActions, type ChainPort } from "./chain-actions.ts";
import { loadApiConfig } from "./config.ts";
import { poolTransaction } from "./pool-transaction.ts";

const config = loadApiConfig(process.env);
const pool = new pg.Pool({ connectionString: config.databaseUrl });

// Every migration file must be recorded in schema_migrations (scripts/migrate.mjs). Applying them is a separate step.
const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const files = (await readdir(migrationsDir)).filter((name) => name.endsWith(".sql")).sort();
const applied = await pool.query("SELECT filename FROM schema_migrations").catch(() => ({ rows: [] }));
const appliedNames = new Set(applied.rows.map((row) => String(row.filename)));
const missing = files.filter((name) => !appliedNames.has(name));
if (missing.length > 0) {
  throw new Error(`database migrations are not applied (${missing.join(", ")}); run: pnpm migrate`);
}

const provider = new BlockfrostProvider(config.chain.projectId);
// The chain port is the only chain edge of execute. submitTx checks that the provider returns the transaction id
// that the signed bytes hash to.
const chain: ChainPort = {
  submitTx: async (signedTx) => (await submitTx(signedTx, { submitter: provider })).txHash,
  getTxStatus: (txId) => getTxStatus(txId, { config: config.chain }),
};

const transaction = poolTransaction(pool);
const app = buildApp({
  db: pool,
  ownerLogin: config.ownerLogin,
  integrityKey: config.integrityKey,
  escrow: config.escrow,
  escrowPrepare: { scriptAddress: config.escrow.scriptAddress, fetcher: provider, evaluator: provider },
  budget: createBudgetGuard(transaction),
  transaction,
  chain,
  // getBudget stays unconnected: the budget summary (T4.3) has not merged, so GET /api/procurements/:id returns its
  // marked stub (never made-up numbers).
  logger: { level: process.env.LOG_LEVEL ?? "info" },
});

const swept = await reconcileOpenActions({ transaction, chain }, new Date());
app.log.info({ event: "startup_reconcile", checked: swept.checked, decided: swept.decided }, "start-up reconciliation done");

await app.listen({ host: config.host, port: config.port });

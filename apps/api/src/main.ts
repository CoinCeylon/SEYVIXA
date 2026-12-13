// B2 (bundle BB): starts the gateway API. `pnpm --filter @seyvixa/api start` (reads ../../.env). It refuses to start
// on a missing or placeholder value, checks that every migration has been applied, builds the real wiring
// (pooled transactions, budget guard, chain port, escrow settings) and then decides any escrow action that an
// earlier run left EXECUTING or UNKNOWN (T1.3c). Nothing here logs a secret, a ticket or a signed transaction.
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import { createBudgetGuard, createGetBudget, parseOwnerLimitsFromEnv } from "@seyvixa/budget";
import { BlockfrostProvider, getTxStatus, submitTx } from "@seyvixa/chain";
import { buildApp } from "./app.ts";
import { reconcileOpenActions, type ChainPort, type SettlementSucceededHook } from "./chain-actions.ts";
import { processBudgetReleaseOutbox } from "./budget-recovery.ts";
import { createConnectorClient } from "./connector-client.ts";
import { loadApiConfig } from "./config.ts";
import { loadGeminiProviderFromEnv } from "@seyvixa/agents/llm-provider";
import { createActionTwinGeminiExplainer } from "./action-twin-ai.ts";
import { poolTransaction } from "./pool-transaction.ts";
import { ensureSettlementReceipts } from "./receipts.ts";
import { createMidnightPreviewVerifier } from "./supplier-verify.ts";
import { loadCompiledMidnightLedgerDecoder } from "./midnight-ledger-decoder.ts";

const config = loadApiConfig(process.env);
const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 20_000,
});
pool.on("error", (err) => {
  // Prevent unhandled idle pooler socket resets (e.g. Supabase Session Pooler) from crashing the API process.
  console.error("Postgres pool idle client error:", err.message);
});

// Every migration file must be recorded in schema_migrations (scripts/migrate.mjs). Applying them is a separate step.
const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "migrations");
const files = (await readdir(migrationsDir)).filter((name) => name.endsWith(".sql")).sort();
let applied!: { rows: Record<string, unknown>[] };
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    applied = await pool.query("SELECT filename FROM schema_migrations");
    break;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "42P01") {
      throw new Error("database migrations are not applied (no schema_migrations table); run: pnpm migrate");
    }
    if (attempt < 3 && (code === "ECONNRESET" || code === "ETIMEDOUT" || code === "EAI_AGAIN")) {
      await new Promise((r) => setTimeout(r, 1000 * attempt));
      continue;
    }
    throw new Error(`cannot reach the database (${code ?? "no error code"})`);
  }
}
const appliedNames = new Set(applied.rows.map((row) => String(row.filename)));
const missing = files.filter((name) => !appliedNames.has(name));
if (missing.length > 0) {
  throw new Error(`database migrations are not applied (${missing.join(", ")}); run: pnpm migrate`);
}

const provider = new BlockfrostProvider(config.chain.projectId);
// The chain port is the only chain edge of execute. submitTx checks that the provider returns the transaction id
// that the signed bytes hash to.
const chain: ChainPort = {
  submitTx: async (signedTx) => {
    try {
      return (await submitTx(signedTx, { submitter: provider })).txHash;
    } catch (err) {
      console.error("[seyvixa] Cardano submitTx error:", err instanceof Error ? err.message : String(err));
      throw err;
    }
  },
  getTxStatus: (txId) => getTxStatus(txId, { config: config.chain }),
};

const transaction = poolTransaction(pool);
const rawReceiptKey = process.env.RECEIPT_SIGNING_PRIVATE_KEY?.trim() ?? "";
const hasReceiptSigningKey = rawReceiptKey.length > 0 && !/^(replace_me|fake-)/i.test(rawReceiptKey);
const onSettlementSucceeded: SettlementSucceededHook | undefined = hasReceiptSigningKey
  ? async ({ ownerId, procurementId }) => {
      await ensureSettlementReceipts(pool, ownerId, procurementId);
    }
  : undefined;

const midnightIndexerUrl = process.env.MIDNIGHT_INDEXER_URL?.trim() ?? "";
const midnightContractAddress = process.env.MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS?.trim() ?? "";
const midnightRequireLivePreview = process.env.MIDNIGHT_REQUIRE_LIVE_PREVIEW?.trim() === "true";
// Degraded, explicit opt-in to the pre-hardening substring scan of opaque Midnight contract state.
// Default OFF: without a compiled-contract ledger decoder the Preview verifier fails closed (Level 2).
const midnightAllowLegacyOpaqueScan = process.env.MIDNIGHT_ALLOW_LEGACY_OPAQUE_STATE_SCAN?.trim() === "true";
if (midnightAllowLegacyOpaqueScan && process.env.NODE_ENV === "production") {
  throw new Error("MIDNIGHT_ALLOW_LEGACY_OPAQUE_STATE_SCAN=true is refused when NODE_ENV=production (substring matching is not exact decoding).");
}
if (midnightAllowLegacyOpaqueScan) {
  console.warn("[seyvixa] MIDNIGHT_ALLOW_LEGACY_OPAQUE_STATE_SCAN=true: Midnight state is matched by substring (DEGRADED, not exact decoding).");
}
const midnightLedgerDecoder =
  midnightIndexerUrl.length > 0 && midnightContractAddress.length > 0
    ? await loadCompiledMidnightLedgerDecoder()
    : undefined;
if (midnightLedgerDecoder) {
  console.info("[seyvixa] Midnight compiled Compact ledger decoder loaded (Level 1 exact state verification enabled).");
}
const midnightVerifier =
  midnightIndexerUrl.length > 0 && midnightContractAddress.length > 0
    ? createMidnightPreviewVerifier({
        indexerUrl: midnightIndexerUrl,
        contractAddress: midnightContractAddress,
        ledgerDecoder: midnightLedgerDecoder,
        allowLegacyOpaqueSubstringScan: midnightAllowLegacyOpaqueScan,
      })
    : undefined;

// 1C: optional owner-level monthly / per-transaction limits from the environment (label OWNER_CONFIGURED). A malformed
// value throws here, so the gateway refuses to start instead of running unlimited by mistake. Unset = no owner limit.
const ownerLimits = parseOwnerLimitsFromEnv(process.env);
const budget = createBudgetGuard(transaction, { ownerLimits });
const app = buildApp({
  db: pool,
  ownerLogin: config.ownerLogin,
  integrityKey: config.integrityKey,
  secureCookie: config.secureCookie,
  escrow: config.escrow,
  escrowPrepare: { scriptAddress: config.escrow.scriptAddress, fetcher: provider, evaluator: provider },
  midnightVerifier,
  midnightRequireLivePreview,
  budget,
  transaction,
  chain,
  onSettlementSucceeded,
  // BC: the gateway is the only holder of the connector credential. Read actions call the connectors through it.
  connectors: createConnectorClient({ baseUrl: config.connectorUrl, credential: config.connectorCredential }),
  // T4.3: Real read-only budget summary for GET /api/procurements/:id
  getBudget: createGetBudget(pool),
  actionTwinExplainer: createActionTwinGeminiExplainer(),
  // D80: null unless GEMINI_API_KEY is set; the TRUST_RAG step then stays DETERMINISTIC FALLBACK.
  trustRagLlmProvider: loadGeminiProviderFromEnv(),
  logger: { level: process.env.LOG_LEVEL ?? "info" },
});

// If the chain provider is down at start-up the sweep is skipped, not fatal: the API still refuses to execute anything
// it cannot inspect, and an owner's retry reconciles the same actions. A crash loop would only hide that.
try {
  const swept = await reconcileOpenActions({ transaction, chain, onSettlementSucceeded }, new Date());
  app.log.info({ event: "startup_reconcile", checked: swept.checked, decided: swept.decided }, "start-up reconciliation done");
} catch {
  app.log.error({ event: "startup_reconcile_failed" }, "start-up reconciliation failed; open escrow actions are reconciled on retry");
}

// Recover any durable budget-release outbox events left PENDING or lease-expired by a previous crash
try {
  const drained = await processBudgetReleaseOutbox(pool, { transaction, budget, now: () => new Date() }, { limit: 50 });
  app.log.info({ event: "startup_budget_outbox_drain", ...drained }, "start-up budget release outbox drain done");
} catch {
  app.log.error({ event: "startup_budget_outbox_drain_failed" }, "start-up budget release outbox drain failed; pending events remain durable for retry");
}

await app.listen({ host: config.host, port: config.port });

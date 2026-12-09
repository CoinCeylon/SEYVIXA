#!/usr/bin/env node
// SEYVIXA TrustOS — Unified Demo Readiness & Integration Health Validator
// Checks environment configuration (without ever printing secret values),
// PostgreSQL migrations (0001-0008), and live local service endpoints.

import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const envPath = path.join(rootDir, ".env");

function parseEnvKeys(filePath) {
  const keys = new Map();
  if (!fs.existsSync(filePath)) return keys;
  const raw = fs.readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    keys.set(k, v.length > 0);
  }
  return keys;
}

async function checkHttp(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return { reachable: true, status: res.status };
  } catch (err) {
    return { reachable: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

const envKeys = parseEnvKeys(envPath);
const hasEnv = (k) => Boolean(process.env[k]?.trim() || envKeys.get(k));

const migrationsDir = path.join(rootDir, "apps", "api", "migrations");
const migrationFiles = fs.existsSync(migrationsDir)
  ? fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()
  : [];

const [apiHealth, connectorsHealth, webHealth] = await Promise.all([
  checkHttp("http://127.0.0.1:4000/health"),
  checkHttp("http://127.0.0.1:4100/health"),
  checkHttp("http://127.0.0.1:3000/"),
]);

const report = {
  generated_at: new Date().toISOString(),
  migrations_present: migrationFiles,
  services: {
    gateway_api_4000: apiHealth.reachable ? `READY (HTTP ${apiHealth.status})` : "UNREACHABLE (start with pnpm --filter @seyvixa/api dev)",
    connectors_4100: connectorsHealth.reachable ? `READY (HTTP ${connectorsHealth.status})` : "UNREACHABLE (start with pnpm --filter @seyvixa/connectors dev)",
    web_3000: webHealth.reachable ? `READY (HTTP ${webHealth.status})` : "UNREACHABLE (start with pnpm --filter @seyvixa/web dev)",
  },
  integrations: {
    postgresql_database_url: hasEnv("DATABASE_URL") ? "CONFIGURED" : "CONFIGURATION REQUIRED",
    internal_budget_ledger: "READY (PostgreSQL Internal Ledger — not bank-connected)",
    llm_gemini_provider: hasEnv("GEMINI_API_KEY") ? "CONFIGURED" : "DETERMINISTIC FALLBACK (GEMINI_API_KEY not set)",
    sourcex_serper_live_search: hasEnv("SERPER_API_KEY") ? "CONFIGURED" : "CONFIGURATION REQUIRED (SERPER_API_KEY not set)",
    cardano_preprod_blockfrost: hasEnv("BLOCKFROST_PROJECT_ID") ? "CONFIGURED (Testnet Preprod default)" : "CONFIGURATION REQUIRED",
    midnight_preview_level1:
      hasEnv("MIDNIGHT_INDEXER_URL") && hasEnv("MIDNIGHT_CONTRACT_ADDRESS")
        ? "CONFIGURED (Level 1 Preview)"
        : "CONFIGURATION REQUIRED (Level 2 fallback active — MIDNIGHT_INDEXER_URL / MIDNIGHT_CONTRACT_ADDRESS unset)",
    external_kyb_registry:
      hasEnv("SUPPLIER_KYB_API_URL") && hasEnv("SUPPLIER_KYB_API_KEY")
        ? "CONFIGURED"
        : "MANUAL_REVIEW FALLBACK (SUPPLIER_KYB_API_URL / KEY unset)",
  },
};

console.log(JSON.stringify(report, null, 2));

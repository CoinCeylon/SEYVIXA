// services/agents/src/trust-arena/run-cli.ts — Executable TrustArena Benchmark Runner
// Runs all 25 scenarios using live Gemini (when GEMINI_API_KEY is configured) and/or a live gateway
// (when GATEWAY_BASE_URL + agent credentials are configured), and writes the measured JSON report.
// Never logs keys or credentials.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadGeminiProviderFromEnv } from "../llm-provider.ts";
import { runTrustArenaBenchmark, type TrustArenaLiveGatewayConfig } from "./index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const defaultOutPath = resolve(here, "../../../../apps/web/mocks/trust-arena-report.json");

function isUsableToken(val: string | undefined): val is string {
  return typeof val === "string" && val.trim().length >= 16 && !val.trim().startsWith("REPLACE_ME");
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf("--out");
  const outPath = outIdx >= 0 && args[outIdx + 1] ? resolve(args[outIdx + 1]!) : defaultOutPath;

  const llmProvider = loadGeminiProviderFromEnv(process.env);
  let liveGateway: TrustArenaLiveGatewayConfig | null = null;
  if (
    process.env.GATEWAY_BASE_URL &&
    isUsableToken(process.env.PROCUREMENT_AGENT_CREDENTIAL) &&
    isUsableToken(process.env.FINANCE_AGENT_CREDENTIAL)
  ) {
    liveGateway = {
      baseUrl: process.env.GATEWAY_BASE_URL,
      procurementCredential: process.env.PROCUREMENT_AGENT_CREDENTIAL,
      financeCredential: process.env.FINANCE_AGENT_CREDENTIAL,
      procurementId: process.env.DEMO_PROCUREMENT_ID,
    };
  }

  const report = await runTrustArenaBenchmark({ llmProvider, liveGateway });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  console.log(
    JSON.stringify(
      {
        wrote: outPath,
        fixture_version: report.fixture_version,
        mode: report.mode,
        gateway_mode: report.gateway_mode,
        model_id: report.model_id,
        passed: `${report.passed_scenarios}/${report.total_scenarios}`,
        metrics: report.metrics,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

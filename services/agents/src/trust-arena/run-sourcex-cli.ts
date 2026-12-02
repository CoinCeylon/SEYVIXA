// services/agents/src/trust-arena/run-sourcex-cli.ts — Executable SourceX 15-Scenario Benchmark Runner
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AgentGatewayClient, createGatewaySourceXExecutor } from "../client.ts";
import { loadGeminiProviderFromEnv } from "../llm-provider.ts";
import { DEMO_PROCUREMENT_ID } from "../types.ts";
import { runSourceXArenaBenchmark } from "./sourcex-scenarios.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../../../../apps/web/mocks/sourcex-arena-report.json");

function isUsableSecret(v: string | undefined): v is string {
  return typeof v === "string" && v.trim().length >= 8 && !v.trim().startsWith("REPLACE_ME");
}

async function main() {
  const llmProvider = loadGeminiProviderFromEnv(process.env);
  const baseUrl = process.env.GATEWAY_BASE_URL ?? "http://127.0.0.1:4000";
  const procCred = process.env.PROCUREMENT_AGENT_CREDENTIAL;
  const serperKey = process.env.SERPER_API_KEY;
  const procurementId = process.env.DEMO_PROCUREMENT_ID ?? DEMO_PROCUREMENT_ID;

  let liveGatewayExecutor = null;
  let liveSerperEnabled = false;
  if (isUsableSecret(procCred) && isUsableSecret(serperKey)) {
    const client = new AgentGatewayClient({ baseUrl, agentCredential: procCred });
    liveGatewayExecutor = createGatewaySourceXExecutor(client, procurementId);
    liveSerperEnabled = true;
  }

  const report = await runSourceXArenaBenchmark({
    llmProvider,
    liveGatewayExecutor,
    liveSerperEnabled,
  });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(
    JSON.stringify(
      {
        wrote: outPath,
        fixture_version: report.fixture_version,
        model_id: report.model_id,
        passed: `${report.passed_scenarios}/${report.total_scenarios}`,
        source_breakdown: report.source_breakdown,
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

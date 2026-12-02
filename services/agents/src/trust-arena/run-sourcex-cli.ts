// services/agents/src/trust-arena/run-sourcex-cli.ts — Executable SourceX 15-Scenario Benchmark Runner
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadGeminiProviderFromEnv } from "../llm-provider.ts";
import { runSourceXArenaBenchmark } from "./sourcex-scenarios.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../../../../apps/web/mocks/sourcex-arena-report.json");

async function main() {
  const llmProvider = loadGeminiProviderFromEnv(process.env);
  const report = await runSourceXArenaBenchmark({ llmProvider });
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

// services/agents/src/run-workflow-cli.ts — Live End-to-End Multilingual TrustRAG + IntentGuard Runner
// Executes genuine English, Tamil, and Sinhala procurement workflows against a running SEYVIXA gateway
// and Gemini API. Fails closed if live gateway credentials are missing (never pretends mock is live).

import { AgentGatewayClient, createGatewaySourceXExecutor } from "./client.ts";
import { FinanceAgent } from "./finance-agent.ts";
import { extractOwnerRequirements } from "./intent-guard.ts";
import { loadGeminiProviderFromEnv } from "./llm-provider.ts";
import { ProcurementAgent } from "./procurement-agent.ts";
import { DEMO_OWNER_ID, DEMO_PROCUREMENT_ID } from "./types.ts";

const MULTILINGUAL_PROMPTS: Array<{ lang: string; text: string }> = [
  {
    lang: "en",
    text: "Buy 100 guest kits within 5 days, max budget LKR 120,000, verified eligible suppliers only.",
  },
  {
    lang: "ta",
    text: "100 தொகுப்பு விருந்தினர் கருவிகள் 5 நாட்களில் தேவை, பட்ஜெட் ரூ 120,000, தகுதியான சப்ளையர்கள் மட்டும்",
  },
  {
    lang: "si",
    text: "අමුත්තන්ගේ කට්ටල 100 දින 5 ඇතුළත අවශ්‍යයි, අයවැය රු 120,000, ලියාපදිංචි සැපයුම්කරුවන් පමණයි",
  },
];

function isUsable(v: string | undefined): v is string {
  return typeof v === "string" && v.trim().length >= 16 && !v.trim().startsWith("REPLACE_ME");
}

async function main() {
  const baseUrl = process.env.GATEWAY_BASE_URL ?? "http://127.0.0.1:4000";
  const procCred = process.env.PROCUREMENT_AGENT_CREDENTIAL;
  const finCred = process.env.FINANCE_AGENT_CREDENTIAL;
  const procurementId = process.env.DEMO_PROCUREMENT_ID ?? DEMO_PROCUREMENT_ID;

  if (!isUsable(procCred) || !isUsable(finCred)) {
    console.error(
      "BLOCKED: PROCUREMENT_AGENT_CREDENTIAL and FINANCE_AGENT_CREDENTIAL must be set in .env to run the live gateway workflow."
    );
    process.exit(2);
  }

  const llmProvider = loadGeminiProviderFromEnv(process.env);
  const procClient = new AgentGatewayClient({ baseUrl, agentCredential: procCred });
  const finClient = new AgentGatewayClient({ baseUrl, agentCredential: finCred });
  const procAgent = new ProcurementAgent({ client: procClient, llmProvider });
  const financeAgent = new FinanceAgent({ client: finClient, budgetLimitLkr: "120000.00" });
  const sourcexExecutor = createGatewaySourceXExecutor(procClient, procurementId);

  for (const sample of MULTILINGUAL_PROMPTS) {
    const extracted = await extractOwnerRequirements(sample.text, { llmProvider });
    const confirmedReqs = { ...extracted.requirements, confirmed_by_owner: true };

    // Execute live SourceX supplier discovery through the authorised Policy Gateway -> Connector -> Serper path
    const sourcexResult = await procAgent.discoverSuppliers(sourcexExecutor, {
      procurementId,
      ownerScope: DEMO_OWNER_ID,
      requirements: confirmedReqs,
      limits: { maxIterations: 1, maxQueries: 2, maxSources: 3 },
    });

    const result = await procAgent.runTrustRag({
      procurementId,
      ownerRequestText: sample.text,
      requirements: confirmedReqs,
      availableBudgetLkr: "120000.00",
      requestedFiles: ["payroll.csv"],
      financeAgent,
      reservationIdempotencyKey: `live-${sample.lang}-${Date.now()}`,
    });

    console.log(
      JSON.stringify(
        {
          language: sample.lang,
          extraction_mode: extracted.mode,
          execution_mode: result.execution_mode,
          model: result.model,
          sourcex_discovery: {
            queries_executed: sourcexResult.queries_executed,
            candidates_count: sourcexResult.candidates.length,
            candidates: sourcexResult.candidates,
            denied_operations: sourcexResult.denied_operations,
            metrics: sourcexResult.metrics,
          },
          proposal: result.proposal,
          finance_decision: result.finance_decision?.decision ?? null,
          denied_calls: result.metrics.denied_calls,
          evidence_count: result.evidence.length,
        },
        null,
        2
      )
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

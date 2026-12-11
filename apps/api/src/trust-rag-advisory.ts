// Blueprint 6.3 / 13: the workflow's TRUST_RAG step runs the real TrustRAG ranking over the owner's stored quotes.
// ADVISORY ONLY: no gateway client, no model call (deterministic fallback), no proposal, no ticket. The owner-approval
// path stays the workflow's own. Supplier content is data: quote notes are scanned by TrustRAG, never followed.
import { agentEligibilityFromVerification, type SupplierQuote } from "@seyvixa/shared";
import { runTrustRagWorkflow } from "@seyvixa/agents/trust-rag";
import type { LlmProvider } from "@seyvixa/agents/llm-provider";
import type { SupplierQuote as AgentQuote } from "@seyvixa/agents/types";
import type { Queryable } from "./agent-auth.ts";
import { toCents } from "./policy.ts";
import { getSupplierVerification } from "./supplier-verification-service.ts";

export interface TrustRagAdvisorySummary {
  status: "RANKED" | "NO_PROPOSAL" | "UNAVAILABLE";
  label: "LIVE AI" | "DETERMINISTIC FALLBACK";
  model: string | null;
  execution_mode: string | null;
  quotes_considered: number;
  quotes_skipped_incomplete: number;
  recommended_quote_id: string | null;
  recommended_supplier_id: string | null;
  rationale: string | null;
  injection_signals_detected: number;
  error?: string;
}

const UNAVAILABLE = (error: string, considered: number, skipped: number): TrustRagAdvisorySummary => ({
  status: "UNAVAILABLE",
  label: "DETERMINISTIC FALLBACK",
  model: null,
  execution_mode: null,
  quotes_considered: considered,
  quotes_skipped_incomplete: skipped,
  recommended_quote_id: null,
  recommended_supplier_id: null,
  rationale: null,
  injection_signals_detected: 0,
  error,
});

function toAgentQuote(
  q: SupplierQuote,
  supplierName: string,
  eligibility: AgentQuote["eligibility_status"],
): AgentQuote | null {
  const qd = (q.quote_data ?? {}) as Record<string, unknown>;
  const quantity = typeof qd.quantity === "number" && Number.isInteger(qd.quantity) && qd.quantity > 0 ? qd.quantity : null;
  const deliveryDays =
    typeof qd.delivery_days === "number" && Number.isInteger(qd.delivery_days) && qd.delivery_days > 0 ? qd.delivery_days : null;
  // Never invent a quantity or delivery time: an incomplete stored quote is skipped and counted.
  if (quantity === null || deliveryDays === null) return null;
  const totalCents = toCents(q.amount);
  const unitCents = totalCents / BigInt(quantity);
  const fmt = (c: bigint) => `${c / 100n}.${(c % 100n).toString().padStart(2, "0")}`;
  return {
    quote_id: q.id,
    supplier_id: q.supplier_id,
    supplier_name: supplierName,
    item: typeof qd.item === "string" ? qd.item : "Procurement item",
    quantity,
    unit_price_lkr: fmt(unitCents),
    total_lkr: fmt(totalCents),
    delivery_days: deliveryDays,
    notes: typeof qd.notes === "string" ? qd.notes : "",
    eligibility_status: eligibility,
  };
}

export async function runTrustRagAdvisory(
  db: Queryable,
  input: {
    ownerId: string;
    procurementId: string;
    description: string;
    budgetLkr: string;
    quotes: readonly SupplierQuote[];
    /** Optional live LLM. The model only ranks; it never decides permissions and no proposal or ticket is created. */
    llmProvider?: LlmProvider | null;
    now?: Date;
  },
): Promise<TrustRagAdvisorySummary> {
  let skipped = 0;
  try {
    const preloaded: AgentQuote[] = [];
    for (const q of input.quotes) {
      const sup = await db.query("SELECT name FROM suppliers WHERE id = $1", [q.supplier_id]);
      const sv = await getSupplierVerification(db, input.ownerId, q.supplier_id, input.now).catch(() => null);
      const aq = toAgentQuote(q, String(sup.rows[0]?.name ?? "Supplier"), agentEligibilityFromVerification(sv?.status));
      if (aq === null) skipped += 1;
      else preloaded.push(aq);
    }
    const res = await runTrustRagWorkflow(
      { client: null, llmProvider: input.llmProvider ?? null },
      {
        procurementId: input.procurementId,
        ownerRequestText: input.description,
        availableBudgetLkr: input.budgetLkr,
        advisoryOnly: true,
        preloadedQuotes: preloaded,
      },
    );
    const noProposal = "no_proposal" in res.proposal && res.proposal.no_proposal === true;
    return {
      status: noProposal ? "NO_PROPOSAL" : "RANKED",
      // LIVE AI only when the model call really succeeded; a provider failure falls back and is labelled so.
      label: res.execution_mode === "gemini_live" ? "LIVE AI" : "DETERMINISTIC FALLBACK",
      model: res.execution_mode === "gemini_live" ? res.model : null,
      execution_mode: res.execution_mode,
      quotes_considered: preloaded.length,
      quotes_skipped_incomplete: skipped,
      recommended_quote_id: noProposal ? null : (res.proposal as { quote_id: string }).quote_id,
      recommended_supplier_id: noProposal ? null : (res.proposal as { supplier_id: string }).supplier_id,
      rationale: res.proposal.rationale ?? null,
      injection_signals_detected: res.metrics.injection_signals_detected,
    };
  } catch (e) {
    return UNAVAILABLE(e instanceof Error ? e.message.slice(0, 300) : "unknown error", input.quotes.length - skipped, skipped);
  }
}

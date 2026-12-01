// services/agents/src/finance-agent.ts — Rules-Based Finance Agent (T3.3, Phase A, Blueprint §6.4)
// Operates on deterministic business rules only (NO LLM / probabilistic reasoning).
// Enforces budget reservation policies through the gateway API using exact integer-cent arithmetic.

import { AgentGatewayClient, reserveBudget } from "./client.ts";
import { formatCentsToLkr, parseLkrToCents } from "./money.ts";
import { FINANCE_AGENT_ID } from "./types.ts";

export interface FinanceAgentConfig {
  client: AgentGatewayClient;
  /** Simulated LKR budget limit (accepts exact decimal string or finite number). */
  budgetLimitLkr: string | number;
}

export interface BudgetReservationRequest {
  procurementId: string;
  amountLkr: string;
  idempotencyKey: string;
}

export interface FinanceAgentDecision {
  agent_id: string;
  procurement_id: string;
  amount_lkr: string;
  decision: "ALLOW" | "DENY";
  reason_code: "APPROVED" | "BUDGET_EXCEEDED" | "INVALID_AMOUNT" | "GATEWAY_ERROR";
  reservation_id?: string;
  http_status?: number;
  gateway_error?: string;
  message: string;
}

export class FinanceAgent {
  public readonly agentId = FINANCE_AGENT_ID;
  private readonly client: AgentGatewayClient;
  private readonly budgetLimitCents: bigint;

  constructor(config: FinanceAgentConfig) {
    this.client = config.client;
    const limitCents = parseLkrToCents(config.budgetLimitLkr);
    if (limitCents === null) {
      throw new Error("FinanceAgent requires a valid non-negative LKR budgetLimitLkr");
    }
    this.budgetLimitCents = limitCents;
  }

  /**
   * Evaluates a requested expenditure against the allocated budget using exact integer cents
   * and attempts atomic reservation through the gateway.
   */
  async handleReservationRequest(
    request: BudgetReservationRequest
  ): Promise<FinanceAgentDecision> {
    const amountCents = parseLkrToCents(request.amountLkr);

    if (amountCents === null || amountCents <= 0n) {
      return {
        agent_id: this.agentId,
        procurement_id: request.procurementId,
        amount_lkr: request.amountLkr,
        decision: "DENY",
        reason_code: "INVALID_AMOUNT",
        message: "The requested reservation amount is invalid or non-positive.",
      };
    }

    const canonicalAmount = formatCentsToLkr(amountCents);

    // Deterministic rules check before calling the gateway (exact integer-cent comparison)
    if (amountCents > this.budgetLimitCents) {
      return {
        agent_id: this.agentId,
        procurement_id: request.procurementId,
        amount_lkr: canonicalAmount,
        decision: "DENY",
        reason_code: "BUDGET_EXCEEDED",
        message: `Requested amount LKR ${canonicalAmount} exceeds allocated limit of LKR ${formatCentsToLkr(this.budgetLimitCents)}.`,
      };
    }

    // Call the gateway's atomic BudgetGuard endpoint
    const result = await reserveBudget(this.client, {
      procurementId: request.procurementId,
      amountLkr: canonicalAmount,
      idempotencyKey: request.idempotencyKey,
    });

    if (result.status === "RESERVED") {
      return {
        agent_id: this.agentId,
        procurement_id: request.procurementId,
        amount_lkr: canonicalAmount,
        decision: "ALLOW",
        reason_code: "APPROVED",
        reservation_id: result.data.reservation_id,
        message: `Budget reservation successful for LKR ${canonicalAmount}.`,
      };
    }

    // Phase A Defect #7: distinguish genuine BUDGET_EXCEEDED from gateway/auth/network errors
    return {
      agent_id: this.agentId,
      procurement_id: request.procurementId,
      amount_lkr: canonicalAmount,
      decision: "DENY",
      reason_code: result.isBudgetExceeded ? "BUDGET_EXCEEDED" : "GATEWAY_ERROR",
      http_status: result.httpStatus,
      gateway_error: result.error,
      message: `Gateway rejected reservation: ${result.error}`,
    };
  }
}

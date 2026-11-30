// services/agents/src/finance-agent.ts — Rules-Based Finance Agent (T3.3, Blueprint §6.4)
// Operates on deterministic business rules only (NO LLM / probabilistic reasoning).
// Enforces budget reservation policies through the gateway API.

import { AgentGatewayClient, reserveBudget } from "./client.ts";
import { FINANCE_AGENT_ID } from "./types.ts";

export interface FinanceAgentConfig {
  client: AgentGatewayClient;
  budgetLimitLkr: number;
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
  message: string;
}

export class FinanceAgent {
  public readonly agentId = FINANCE_AGENT_ID;
  private readonly client: AgentGatewayClient;
  private readonly budgetLimitLkr: number;

  constructor(config: FinanceAgentConfig) {
    this.client = config.client;
    this.budgetLimitLkr = config.budgetLimitLkr;
  }

  /**
   * Evaluates a requested expenditure against the allocated budget and attempts reservation.
   */
  async handleReservationRequest(
    request: BudgetReservationRequest
  ): Promise<FinanceAgentDecision> {
    const amountNum = parseFloat(request.amountLkr);

    if (isNaN(amountNum) || amountNum <= 0) {
      return {
        agent_id: this.agentId,
        procurement_id: request.procurementId,
        amount_lkr: request.amountLkr,
        decision: "DENY",
        reason_code: "INVALID_AMOUNT",
        message: "The requested reservation amount is invalid or non-positive.",
      };
    }

    // Deterministic rules check before calling the gateway
    if (amountNum > this.budgetLimitLkr) {
      return {
        agent_id: this.agentId,
        procurement_id: request.procurementId,
        amount_lkr: request.amountLkr,
        decision: "DENY",
        reason_code: "BUDGET_EXCEEDED",
        message: `Requested amount LKR ${request.amountLkr} exceeds allocated limit of LKR ${this.budgetLimitLkr.toFixed(2)}.`,
      };
    }

    // Call the gateway's atomic BudgetGuard endpoint
    const result = await reserveBudget(this.client, {
      procurementId: request.procurementId,
      amountLkr: request.amountLkr,
      idempotencyKey: request.idempotencyKey,
    });

    if (result.status === "RESERVED") {
      return {
        agent_id: this.agentId,
        procurement_id: request.procurementId,
        amount_lkr: request.amountLkr,
        decision: "ALLOW",
        reason_code: "APPROVED",
        reservation_id: result.data.reservation_id,
        message: `Budget reservation successful for LKR ${request.amountLkr}.`,
      };
    }

    return {
      agent_id: this.agentId,
      procurement_id: request.procurementId,
      amount_lkr: request.amountLkr,
      decision: "DENY",
      reason_code: "BUDGET_EXCEEDED",
      message: `Gateway rejected reservation: ${result.error}`,
    };
  }
}

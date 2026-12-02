// apps/web/app/settlement/page.test.ts — Unit tests for Screen 3 Settlement Centre Real API integration & states (T9.9, T9.10)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createApiClient,
  fetchSettlementWithFallback,
  getMockProcurementDetail,
  getMockSettlement,
} from "../../lib/api.ts";
import type { MidnightData } from "../components/MidnightCard.tsx";
import type { CardanoEscrowItem } from "../components/CardanoEscrowCard.tsx";
import type { ReceiptItem } from "../components/ReceiptCard.tsx";

describe("T9.9 / T9.10 — Screen 3 Settlement & Proof Centre Integration & States", () => {
  it("DV5: uses the stored summary and honest empty states when no settlements exist", async () => {
    const mockDetail = getMockProcurementDetail("40000000-0000-4000-8000-000000000001");
    const mockClient = createApiClient({
      fetch: async () =>
        new Response(JSON.stringify(mockDetail), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const res = await fetchSettlementWithFallback("40000000-0000-4000-8000-000000000001", mockClient);

    assert.equal(res.source, "api");
    assert.equal(res.data.procurement.id, "40000000-0000-4000-8000-000000000001");
    assert.deepEqual(res.data.actions, []);
    assert.deepEqual(res.data.settlements, []);
    assert.equal(res.data.receipt_id, null);
  });

  it("handles fallback to resilient mock data when API is unreachable (T9.10 error state)", async () => {
    const failingClient = createApiClient({
      fetch: async () => {
        throw new Error("504 Gateway Timeout");
      },
    });

    const res = await fetchSettlementWithFallback("40000000-0000-4000-8000-000000000001", failingClient);
    assert.equal(res.source, "mock");
    assert.ok(res.error?.includes("504"));
    assert.equal(res.data.procurement_id, "40000000-0000-4000-8000-000000000001");
    assert.equal(res.data.cardano.level, 1);
    assert.equal(res.data.midnight.level, 2);
  });

  it("strictly enforces test ADA isolation and prohibits currency conversion in escrow data", () => {
    const settlement = getMockSettlement("40000000-0000-4000-8000-000000000001");
    const serialized = JSON.stringify(settlement.cardano);

    // Non-negotiable rules: test ADA has no monetary value and never pays LKR
    assert.equal(/lkr/i.test(serialized), false, "Cardano escrow data must never mention LKR");
    assert.equal(/conversion/i.test(serialized), false, "Cardano escrow data must never mention conversion");
    assert.equal(/exchange_rate/i.test(serialized), false, "Cardano escrow data must never mention rate");
  });
});

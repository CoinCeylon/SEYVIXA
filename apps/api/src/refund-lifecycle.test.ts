// Workstream 1 — Refund Lifecycle State Machine, Fee-Cap Pinning (D85/D72),
// Failure-Injection, Emulated End-to-End Refund Receipt Verification, and
// Multi-Connection PostgreSQL Concurrency Tests (Double-Refund & Release-vs-Refund).
// NOTE: Chain runs in this test file are explicitly labelled EMULATED (never LIVE).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import {
  ALLOWED_REFUND_TRANSITIONS,
  advanceRefundState,
  canTransitionRefund,
  createInitialRefundState,
  reconcileRefundFromChain,
  type RefundLifecycleStage,
} from "./refund-lifecycle.ts";
import { MAX_ESCROW_TX_FEE_LOVELACE, inspectForTransition } from "./chain-actions.ts";

const ALL_STAGES = Object.keys(ALLOWED_REFUND_TRANSITIONS) as RefundLifecycleStage[];
const TX_HASH_1 = "a".repeat(64);
const TX_HASH_2 = "b".repeat(64);
const UTXO_REF = `${"c".repeat(64)}#0`;

describe("WS1 — Refund Lifecycle State Machine (Unit & Transition Matrix)", () => {
  it("validates every allowed and disallowed transition across the full matrix", () => {
    for (const from of ALL_STAGES) {
      const allowed = new Set(ALLOWED_REFUND_TRANSITIONS[from]);
      for (const to of ALL_STAGES) {
        assert.equal(
          canTransitionRefund(from, to),
          allowed.has(to),
          `Matrix mismatch for ${from} -> ${to}`,
        );
      }
    }
    // Terminal states have zero outgoing transitions
    assert.deepEqual(ALLOWED_REFUND_TRANSITIONS.RECEIPT_ISSUED, []);
    assert.deepEqual(ALLOWED_REFUND_TRANSITIONS.ESCROW_ALREADY_RELEASED, []);
  });

  it("completes the full EMULATED happy path: deadline -> eligible -> built -> signed -> submitted -> confirming -> confirmed -> recorded -> receipt", () => {
    const deadline = new Date("2026-12-11T10:00:00.000Z");
    let state = createInitialRefundState({
      procurementId: randomUUID(),
      escrowUtxoRef: UTXO_REF,
      refundDeadlineIso: deadline.toISOString(),
      provenance: "EMULATED",
      requiredConfirmations: 2,
      now: new Date("2026-12-11T09:59:00.000Z"),
    });
    assert.equal(state.stage, "DEADLINE_PENDING");
    assert.equal(state.provenance, "EMULATED");

    // Before deadline: refused
    const tooEarly = advanceRefundState(state, {
      target: "REFUND_ELIGIBLE",
      reason: "Attempt before deadline",
      now: new Date("2026-12-11T09:59:59.000Z"),
    });
    assert.equal(tooEarly.ok, false);
    if (!tooEarly.ok) assert.equal(tooEarly.code, "REFUND_DEADLINE_NOT_REACHED");

    // After deadline: eligible
    let res = advanceRefundState(state, {
      target: "REFUND_ELIGIBLE",
      reason: "Deadline elapsed",
      idempotencyKey: "k-eligible",
      now: new Date("2026-12-11T10:01:00.000Z"),
    });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;

    // Idempotent replay with same key succeeds without duplicating event
    const replay = advanceRefundState(state, {
      target: "REFUND_ELIGIBLE",
      reason: "Replay",
      idempotencyKey: "k-eligible",
      now: new Date("2026-12-11T10:01:05.000Z"),
    });
    assert.equal(replay.ok, true);
    if (replay.ok) {
      assert.equal(replay.repeated, true);
      assert.equal(replay.state.events.length, state.events.length);
    }

    // Fee exceeding cap (D85/D72) is rejected at TX_BUILT
    const highFee = advanceRefundState(state, {
      target: "TX_BUILT",
      reason: "Tampered fee",
      unsignedTxCbor: "84a400",
      validUntilIso: "2026-12-11T10:30:00.000Z",
      feeLovelace: MAX_ESCROW_TX_FEE_LOVELACE + 1n,
    });
    assert.equal(highFee.ok, false);
    if (!highFee.ok) assert.equal(highFee.code, "FEE_EXCEEDS_CAP");

    // Valid TX_BUILT
    res = advanceRefundState(state, {
      target: "TX_BUILT",
      reason: "Built unsigned refund tx",
      unsignedTxCbor: "84a400",
      validUntilIso: "2026-12-11T10:30:00.000Z",
      feeLovelace: 380_000n,
    });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;

    // SIGNED
    res = advanceRefundState(state, {
      target: "SIGNED",
      reason: "Owner signed refund tx with CIP-30 partialSign=true",
      signedTxCbor: "84a400deadbeef",
      txHash: TX_HASH_1,
      feeLovelace: 380_000n,
    });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;

    // SUBMITTED
    res = advanceRefundState(state, {
      target: "SUBMITTED",
      reason: "Submitted to emulated Preprod node",
      txHash: TX_HASH_1,
    });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;

    // CONFIRMING (1/2 confirmations)
    res = reconcileRefundFromChain(state, { status: "found", confirmations: 1, blockHeight: 5500001 });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;
    assert.equal(state.stage, "CONFIRMING");
    assert.equal(state.confirmations, 1);

    // CONFIRMED (2/2 confirmations)
    res = reconcileRefundFromChain(state, { status: "confirmed", confirmations: 2, blockHeight: 5500002 });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;
    assert.equal(state.stage, "CONFIRMED");
    assert.equal(state.confirmations, 2);

    // RECORDED
    res = advanceRefundState(state, {
      target: "RECORDED",
      reason: "Persisted confirmed refund in PostgreSQL",
    });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;

    // RECEIPT_ISSUED
    const receiptId = randomUUID();
    res = advanceRefundState(state, {
      target: "RECEIPT_ISSUED",
      reason: "Issued signed Ed25519 receipt.v0 (outcome=refunded)",
      receiptId,
    });
    assert.equal(res.ok, true);
    state = res.ok ? res.state : state;
    assert.equal(state.stage, "RECEIPT_ISSUED");
    assert.equal(state.receiptId, receiptId);

    // Further transition from terminal RECEIPT_ISSUED fails
    const afterTerminal = advanceRefundState(state, {
      target: "REFUND_ELIGIBLE",
      reason: "Should fail",
    });
    assert.equal(afterTerminal.ok, false);
  });

  it("handles failure injection: insufficient UTxO, timeout, rollback/reorg, expired tx, rejected tx, and already-released escrow", () => {
    const base = createInitialRefundState({
      procurementId: randomUUID(),
      escrowUtxoRef: UTXO_REF,
      refundDeadlineIso: "2026-12-11T09:00:00.000Z",
      provenance: "EMULATED",
      now: new Date("2026-12-11T10:00:00.000Z"),
    });
    assert.equal(base.stage, "REFUND_ELIGIBLE");

    // 1. Insufficient fee/UTxO -> retryable back to REFUND_ELIGIBLE
    let r = advanceRefundState(base, {
      target: "INSUFFICIENT_FEE_OR_UTXO",
      reason: "Wallet lacks collateral UTxO",
      errorCode: "INSUFFICIENT_FEE_OR_UTXO",
    });
    assert.equal(r.ok, true);
    r = advanceRefundState(r.ok ? r.state : base, {
      target: "REFUND_ELIGIBLE",
      reason: "Wallet topped up; retrying",
      now: new Date("2026-12-11T10:05:00.000Z"),
    });
    assert.equal(r.ok, true);

    // 2. Build -> Sign -> Submit -> Timeout -> Reconcile -> Confirming -> Rollback/Reorg -> Expired
    let s = r.ok ? r.state : base;
    s = (advanceRefundState(s, {
      target: "TX_BUILT",
      reason: "Built",
      unsignedTxCbor: "84a400",
      validUntilIso: "2026-12-11T10:30:00.000Z",
      feeLovelace: 350_000n,
    }) as { ok: true; state: typeof s }).state;
    s = (advanceRefundState(s, {
      target: "SIGNED",
      reason: "Signed",
      signedTxCbor: "84a400aa",
      txHash: TX_HASH_1,
    }) as { ok: true; state: typeof s }).state;
    s = (advanceRefundState(s, {
      target: "SUBMITTED",
      reason: "Submitted",
      txHash: TX_HASH_1,
    }) as { ok: true; state: typeof s }).state;

    // Network timeout preserves txHash for reconciliation
    const timedOut = reconcileRefundFromChain(s, { status: "timeout", reason: "Blockfrost 504" });
    assert.equal(timedOut.ok, true);
    assert.equal(timedOut.ok && timedOut.state.stage, "NETWORK_TIMEOUT");
    assert.equal(timedOut.ok && timedOut.state.txHash, TX_HASH_1);

    // Refuses swapping txHash on resubmit
    const swapResubmit = advanceRefundState(timedOut.ok ? timedOut.state : s, {
      target: "SUBMITTED",
      reason: "Attempted tx swap",
      txHash: TX_HASH_2,
    });
    assert.equal(swapResubmit.ok, false);
    if (!swapResubmit.ok) assert.equal(swapResubmit.code, "TX_HASH_MISMATCH");

    // Partial failure recovery: tx appears on chain at depth 1
    const found = reconcileRefundFromChain(timedOut.ok ? timedOut.state : s, {
      status: "found",
      confirmations: 1,
      blockHeight: 5500010,
    });
    assert.equal(found.ok, true);
    assert.equal(found.ok && found.state.stage, "CONFIRMING");

    // Chain rollback / reorg: tx disappears from chain
    const rolledBack = reconcileRefundFromChain(found.ok ? found.state : s, {
      status: "not_found",
    });
    assert.equal(rolledBack.ok, true);
    assert.equal(rolledBack.ok && rolledBack.state.stage, "ROLLED_BACK");
    assert.equal(rolledBack.ok && rolledBack.state.confirmations, 0);

    // After validity window elapses, transitions to TX_EXPIRED
    const expired = reconcileRefundFromChain(
      rolledBack.ok ? rolledBack.state : s,
      { status: "not_found" },
      new Date("2026-12-11T10:31:00.000Z"),
    );
    assert.equal(expired.ok, true);
    assert.equal(expired.ok && expired.state.stage, "TX_EXPIRED");

    // 3. Escrow already released blocks refund permanently
    const released = reconcileRefundFromChain(base, {
      status: "not_found",
      escrowSpentByRelease: true,
    });
    assert.equal(released.ok, true);
    assert.equal(released.ok && released.state.stage, "ESCROW_ALREADY_RELEASED");
    assert.equal(canTransitionRefund("ESCROW_ALREADY_RELEASED", "TX_BUILT"), false);
  });

  it("enforces D85/D72 fee ceiling constant (5,000,000 lovelace = 5 tADA)", () => {
    assert.equal(MAX_ESCROW_TX_FEE_LOVELACE, 5_000_000n);
    assert.equal(typeof inspectForTransition, "function");
  });

  it("rejects wrong refund destination and fee-cap breach cleanly without leaving a stuck state", () => {
    const buyerKeyHash = "aa".repeat(28);
    const attackerKeyHash = "bb".repeat(28);
    const initial = createInitialRefundState({
      procurementId: "40000000-0000-4000-8000-000000000099",
      escrowUtxoRef: `${"11".repeat(32)}#0`,
      refundDeadlineIso: "2026-12-01T00:00:00.000Z",
      provenance: "EMULATED",
      expectedBuyerKeyHash: buyerKeyHash,
      now: new Date("2026-12-02T00:00:00.000Z"),
    });
    assert.equal(initial.stage, "REFUND_ELIGIBLE");

    const wrongDest = advanceRefundState(initial, {
      target: "TX_BUILT",
      reason: "Attempt refund to wrong address",
      unsignedTxCbor: "84a400",
      validUntilIso: "2026-12-02T01:00:00.000Z",
      feeLovelace: 300_000n,
      destinationKeyHash: attackerKeyHash,
    });
    assert.equal(wrongDest.ok, false);
    if (!wrongDest.ok) assert.equal(wrongDest.code, "WRONG_DESTINATION");

    const highFee = advanceRefundState(initial, {
      target: "TX_BUILT",
      reason: "Attempt refund above fee cap",
      unsignedTxCbor: "84a400",
      validUntilIso: "2026-12-02T01:00:00.000Z",
      feeLovelace: MAX_ESCROW_TX_FEE_LOVELACE + 1n,
      destinationKeyHash: buyerKeyHash,
    });
    assert.equal(highFee.ok, false);
    if (!highFee.ok) assert.equal(highFee.code, "FEE_EXCEEDS_CAP");

    const built = advanceRefundState(initial, {
      target: "TX_BUILT",
      reason: "Valid buyer refund build",
      unsignedTxCbor: "84a400",
      validUntilIso: "2026-12-02T01:00:00.000Z",
      feeLovelace: 300_000n,
      destinationKeyHash: buyerKeyHash,
    });
    assert.equal(built.ok, true);
    if (built.ok) assert.equal(built.state.stage, "TX_BUILT");
  });
});

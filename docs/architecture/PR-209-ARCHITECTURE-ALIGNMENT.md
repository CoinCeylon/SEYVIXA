# SEYVIXA — PR #209 (Merged as PR #211) Architecture Alignment Assessment

- **Actual Git Status on `origin/development` (`d843d74`):**
  - PR #208 (`01409d5`): Workflow transaction-boundary hardening — **MERGED**.
  - PR #211 (`7f281ba`, implementing the PR #209 specification): Durable workflow budget reservation recovery outbox (`0010_budget_release_outbox.sql`, `apps/api/src/budget-recovery.ts`, `BR-01`..`BR-09` tests) — **MERGED**.

---

## 1. Strategic Reassessment: 7 Architecture Questions Answered

### Q1: How does budget reservation recovery support AI agent financial authorization?
Whenever an AI agent requests a financial action (booking a service, buying API credits, or purchasing supplies), SEYVIXA atomically reserves funds *before* execution so concurrent agents cannot overspend. If the agent crashes, times out, gets rejected by the human, or fails downstream, **durable transactional outbox recovery (`0010_budget_release_outbox.sql`)** guarantees those reserved funds are reliably released—making AI agent financial commerce safe at scale.

### Q2: Should the recovery mechanism be part of a reusable financial authorization service?
**Yes.** The two-phase outbox (`FOR UPDATE SKIP LOCKED` + lease expiry + exponential backoff + `DEAD_LETTER` + append-only `budget_release_outbox_audit`) and `reconcileBudgetReservations()` are generic distributed-systems primitives. Currently they live in `apps/api/src/budget-recovery.ts` and are tightly coupled to `procurement_id NOT NULL` and procurement-named `event_type` values (`WORKFLOW_CANCELLED`, etc.). In **Phase 4**, they should be generalized into a reusable **Financial Authorization & Recovery Service** inside `services/budget` / `apps/api`.

### Q3: How should financial reservations be associated with agent identity, user identity, and authorized action?
Every financial reservation should carry:
- `owner_id` (authorizing human/organization)
- `agent_id` (requesting AI agent)
- `policy_decision_id` / `action_id` (immutable evaluated action hash)
- Optional `procurement_id` (nullable, populated only when invoked by the procurement vertical) and generic `subject_ref` (e.g., `saas_booking:<id>`, `procurement:<id>`).

### Q4: How should a reservation be tied to a policy decision and approval?
Already partially implemented via `actions.reservation_id` (`PROPOSE_PURCHASE` binds an unclaimed `RESERVED` reservation in `apps/api/src/actions.ts`, and `agent-runner.ts` revalidates `budget_reservations.status = 'RESERVED'` at approval time). For generic AI commerce, every `REQUIRE_APPROVAL` financial action should bind `(action_hash, reservation_id, reservation_group_id)` so the human approves the exact reserved amount and recipient.

### Q5: How can the system ensure a compromised agent cannot reuse an old reservation?
1. Single-use binding (`actions.reservation_id` prevents a second action from claiming an already-bound reservation—already verified in `actions.test.ts`).
2. Strict owner + agent + amount + idempotency-key validation (`VULN-1` fixed in `ledger.ts` and `budget-recovery.ts`).
3. Short reservation TTL / expiry sweep (proposed Phase 4 enhancement: auto-expire unclaimed reservations after TTL via the same `budget_release_outbox` worker).

### Q6: How should cancelled or failed agent actions release financial commitments?
Exactly as implemented in PR #211 (`7f281ba`): **atomically inside the same PostgreSQL transaction** that marks the action/session `CANCELLED`, `REJECTED`, or `FAILED`, insert a `budget_release_outbox` row, then drain asynchronously via `processBudgetReleaseOutbox()` with at-least-once idempotent `BudgetGuard.release()` and startup recovery in `apps/api/src/main.ts`.

### Q7: How should the audit trail connect agent requests, policy decisions, approvals, and financial transactions?
Via a shared **`trace_id` (`trc_*`)** propagated across `agent_execution_sessions`, `agent_execution_logs`, `policy_events`, `actions`, `budget_ledger_entries`, `budget_release_outbox`, and `budget_release_outbox_audit`. Currently `trace_id` is persisted on `agent_execution_sessions` and `agent_execution_logs`; propagating `trace_id` into `policy_events` and `budget_release_outbox` is a recommended additive Phase 4 enhancement.

---

## 2. Recommended Implementation Boundaries (Zero Breaking Changes)

- **Keep PR #208 (`01409d5`) and PR #211 (`7f281ba`) completely intact** — their transaction safety, `FOR UPDATE` locking, outbox recovery, and 755 passing tests are directly reusable in the target AI Agent Security architecture.
- **No code changes required right now** for PR #209/211; schedule the non-breaking generalization (`ALTER TABLE ... ALTER COLUMN procurement_id DROP NOT NULL`, generic `event_type` values, `trace_id` propagation) for **Phase 4** after product-owner approval of this architecture package.

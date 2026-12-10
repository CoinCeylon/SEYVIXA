# Persistent Internal Budget Enforcement Ledger (Phase 4)

> **Modules:** `services/budget/src/ledger.ts` (department/project ledger), `services/budget/src/guard.ts` (procurement-level BudgetGuard) | **Migration:** `0007_production_readiness.sql` (`internal_budget_ledgers`, `budget_ledger_entries`)

## 1. Honest Integration Boundary

- **Current Classification:** **`Internal Ledger`** (PostgreSQL-backed, ACID row-locked, exact `numeric(14, 2)` LKR accounting).
- **Not Bank-Connected:** No live banking or ERP API is connected by default (`BUDGET_ERP_API_URL` / `BUDGET_ERP_API_KEY` are unset). UI badges and API responses explicitly label this system **`Internal Ledger`**.

## 2. Lifecycle & Concurrency Protection

```text
AVAILABLE ──▶ RESERVED ──▶ APPROVED ──▶ COMMITTED ──▶ SETTLED
                 │             │
                 └─────────────┴──(reject / cancel)──▶ RELEASED (returns to AVAILABLE)
```

- **Row-Level Serialization:** `reserve()` and `transition()` execute `SELECT ... FROM internal_budget_ledgers WHERE id = $1 AND owner_id = $2 FOR UPDATE`, preventing concurrent race conditions and overspending.
- **Approval Thresholds:** Each department/project ledger configures `approval_threshold_lkr`; `reserve()` deterministically returns `requiresApproval = amount >= approvalThresholdLkr`.
- **Idempotency:** Unique `idempotency_key` on `budget_ledger_entries` ensures retries return the existing entry (`repeated: true`) without double-counting, and rejects key reuse with mismatched amounts/ledgers.
- **Immutability:** `budget_ledger_entries_append_only_trg` blocks all `UPDATE` and `DELETE` statements on expenditure history.

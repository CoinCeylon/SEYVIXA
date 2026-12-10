# Live Agent Runner Architecture (Phase 2)

> **Module:** `apps/api/src/agent-runner.ts` | **Migration:** `apps/api/migrations/0007_production_readiness.sql` (`agent_execution_sessions`, `agent_execution_logs`)

## 1. Execution State Machine

```text
PENDING ──▶ RUNNING ──▶ WAITING_FOR_APPROVAL ──▶ APPROVED ──▶ EXECUTING ──▶ COMPLETED
   │           │                  │                                │
   │           ▼                  ▼                                ▼
   │        FAILED ──(backoff)──▶ RUNNING                       FAILED
   │           │                  │
   └───────────┴──────────────────┴──(owner reject / cancel)──▶ CANCELLED
```

## 2. Core Guarantees

- **Persistent Sessions & Traceability:** Every run allocates a `trace_id` (`trc_<24-hex>`), persists state in `agent_execution_sessions`, and appends immutable audit records to `agent_execution_logs` (protected by `agent_execution_logs_append_only_trg`).
- **Idempotency:** Duplicate `createAgentExecutionSession` requests with the same `(idempotency_key, owner_id)` return the existing session without creating duplicate runs or duplicate budget reservations (`runner:<sessionId>:reserve`).
- **Policy Gateway Enforcement:** Before reading quotes or proposing a purchase, the runner invokes `checkPolicy` (`QUOTE_READ`, `PROPOSE_PURCHASE`). Policy denials (`AGENT_INACTIVE`, `GRANT_REVOKED`, `SPEND_LIMIT_EXCEEDED`) fail closed immediately and are **not** auto-retried.
- **No self-approval:** The runner always halts at `WAITING_FOR_APPROVAL`; an agent cannot advance it. `decideAgentExecutionSession(..., decision: "APPROVE")` moves `APPROVED → EXECUTING → COMPLETED` and commits held budget; `"REJECT"` or `cancelAgentExecutionSession` releases held budget. **This is a prototype session decision, not the Blueprint 6.5 owner approval:** it has no HTTP route and no production caller, verifies no wallet signature and creates no gateway action. Only the signed `POST /api/actions/evaluate` + `execute` flow authorizes a protected action. `COMPLETED` here means budget committed, not purchase executed.
- **Crash Resumption & Exponential Backoff:** Transient failures record `next_retry_at = now + baseBackoffMs * 2^(attempt-1)` up to `max_attempts`. `pollAndRunPendingSessions` claims due `PENDING` and retryable `FAILED` sessions without duplicate execution.
- **Timeouts & Cancellation:** Each pipeline run executes inside `withTimeout(timeout_ms)` and checks cancellation state before every phase.

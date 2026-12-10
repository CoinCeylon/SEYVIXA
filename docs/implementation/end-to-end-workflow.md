# End-to-End Autonomous Procurement Workflow & Operational Runbook (Phase 6)

## 1. Complete Connected Scenario

1. **Procurement Request:** Owner creates procurement (`POST /api/procurements`) with simulated/internal LKR budget ceiling.
2. **Department Budget Ledger:** Owner creates or selects a department/project `Internal Ledger` (`createInternalBudgetLedger`) with `approval_threshold_lkr`.
3. **Supplier Eligibility Verification:** Supplier registration/tax details & SHA-256 document refs are submitted (`submitSupplierVerification` → `MANUAL_REVIEW` when no external KYB API is configured). Authorized owner/compliance reviews (`reviewSupplierVerification` → `VERIFIED` with `expires_at` or `REJECTED`).
4. **Live Agent Runner Session:** `createAgentExecutionSession` creates a `PENDING` session with `trace_id` and `idempotency_key`.
5. **Policy-Governed Agent Execution (`runAgentExecutionSession` / `pollAndRunPendingSessions`):**
   - Validates active agent grant via Policy Gateway (`checkPolicy`).
   - Collects quotations, filters out QuoteShield-invalid quotes and every supplier that is not `VERIFIED` (D75), then picks the lowest exact-cent LKR price.
   - Atomically reserves budget via `BudgetGuard` (`idempotency_key = runner:<sessionId>:reserve`).
   - Generates structured `recommendation` and halts at **`WAITING_FOR_APPROVAL`**.
6. **Prototype session decision (`decideAgentExecutionSession`, not the owner approval):** this function has no HTTP route and no production caller. It does not verify a wallet signature or create a gateway action. The real owner approval is the signed gateway flow in step 7.
   - **Approve:** `WAITING_FOR_APPROVAL → APPROVED → EXECUTING → COMPLETED`, commits budget reservation, invokes an executor only if one is configured (none is in production), writes `execution_report` and `agent_execution_logs`.
   - **Reject / Cancel:** Releases reserved budget back to `AVAILABLE` and transitions to `CANCELLED`.
7. **Cardano Preprod Escrow & Receipt:** Authorized owner prepares unsigned Preprod escrow tx (`POST /api/escrows`), signs in Lace CIP-30, executes via gateway (`POST /api/actions/execute`), reconciles on-chain confirmation, and verifies the Ed25519 receipt (`GET /api/receipts/:id/verify` / `tools/verifier`).

## 2. Operational Commands

```powershell
# Apply all migrations (including 0007_production_readiness.sql)
pnpm migrate

# Run full workspace typecheck (7/7 packages)
pnpm -r --if-present typecheck

# Run full PostgreSQL API suite (incl. production-readiness.test.ts)
pnpm --filter @seyvixa/api test

# Run budget, chain, verifier, shared, and web suites
pnpm --filter @seyvixa/budget test
pnpm --filter @seyvixa/chain test
pnpm --filter @seyvixa/verifier test
pnpm --filter @seyvixa/web test
```

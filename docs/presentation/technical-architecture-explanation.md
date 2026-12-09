# SEYVIXA TrustOS — Technical Architecture Explanation (For Technical Judges)

## System Topology

- **Monorepo (`pnpm` workspaces):**
  - `packages/shared`: RFC 8785 canonical JSON, SHA-256 hashing, HMAC-SHA256 grant tags, Zod schemas, typed API client.
  - `apps/api`: Fastify Policy Gateway, Owner Auth (`HttpOnly` session cookies), Agent Auth (SHA-256 hashed `sva_` bearer tokens), Workflow Orchestrator (`workflow.ts`), Live Agent Runner (`agent-runner.ts`), Supplier Verification (`supplier-verification-service.ts`), QuoteShield Ed25519 verification (`quote-shield.ts`), ActionTwin read-only simulator (`action-twin.ts`), Midnight Preview verifier (`supplier-verify.ts`), and Policy-Governed Escrow Lifecycle (`escrow-state-machine.ts`).
  - `services/budget`: Atomic `BudgetGuard` + Department/Project `InternalBudgetLedger` (`FOR UPDATE` row locks, exact-cent `BigInt` math).
  - `services/chain`: Cardano Preprod Plutus V3 transaction builders (`lock-tx.ts`, `settlement-tx.ts`), signed-tx inspector (`inspect-submit-tx.ts`), P0-6 reconciler (`reconcile-tx.ts`), and Blockfrost status checker (`tx-status.ts`).
  - `services/connectors` & `services/agents`: SSRF-hardened DNS-pinned Serper web connector, IntentGuard multilingual parser, TrustRAG, TrustArena security test harness.
  - `apps/web`: Next.js 16 App Router dashboard with 3 core operational screens, 6 dedicated AI module products (`/ai/*`), `DataProvenanceBadge`, and `DemoModeGuide`.

## Persistence & Immutability (`0001`–`0008`)

PostgreSQL enforces append-only auditability via `BEFORE UPDATE OR DELETE` triggers on:
- `actions` (immutable payload/hash/salt/owner/type)
- `supplier_signing_keys` & `quote_revisions`
- `procurement_workflow_events` & `sourcex_search_runs`
- `midnight_verifications`
- `agent_execution_logs` & `budget_ledger_entries`
- `supplier_verification_documents` & `escrow_lifecycle_events`

## Security Invariants Verified by Automated Tests
1. Zero `sva_` tokens in browser code (`SEC-02`).
2. ActionTwin never imports or invokes `/api/actions/execute` (`SEC-01`).
3. Cross-owner isolation (`404`) and idempotency key isolation (`VULN-1` fixed).
4. Same-procurement double-reservation prevention (`VULN-2` fixed) + 10-way concurrent lock test.
5. Execution-time TOCTOU revalidation of agent status, policy, QuoteShield, and supplier verification (`VULN-3` fixed).

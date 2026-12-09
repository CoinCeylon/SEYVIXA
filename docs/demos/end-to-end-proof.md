# SEYVIXA TrustOS — Unified End-to-End Proof & Demo Guide

## Overview

This document records the reproducible, database-backed end-to-end procurement lifecycle across SEYVIXA's real Fastify API (`apps/api`), PostgreSQL (`0001`–`0008`), Policy Gateway, BudgetGuard, Internal Budget Ledger, QuoteShield, ActionTwin, Agent Runner, Supplier Verification, and Escrow Lifecycle State Machine.

## Verified End-to-End Flow

1. **Owner Sign-In (`POST /api/auth/login`)**: Authenticates via server-verified `HttpOnly` `sva_session` cookie (never exposes `sva_` agent tokens to the browser).
2. **Procurement Request (`POST /api/procurements`)**: Persists owner-isolated procurement request (`items`, `quantity`, `deadline`, `budget_lkr`).
3. **Workflow & Agent Session Start (`POST /api/procurements/:id/workflow`, `action: "start"`)**:
   - Creates a persistent `procurement_workflows` row AND a linked `agent_execution_sessions` record with a unique `trc_*` trace ID and append-only `agent_execution_logs`.
   - Runs IntentGuard extraction, TrustRAG context lookup, SourceX supplier discovery, QuoteShield Ed25519 authenticity/injection verification, Supplier Verification (`REJECTED` suppliers blocked), Finance & BudgetGuard atomic reservation (`FOR UPDATE`), and ActionTwin read-only dry-run simulation.
   - Pauses at mandatory human-in-the-loop state **`AWAITING_OWNER_APPROVAL`**.
4. **Explicit Owner Approval (`POST /api/procurements/:id/workflow`, `action: "approve"`)**:
   - Binds approval to exact `quote_id`, `quote_revision`, `quote_hash`, `amount_lkr`, and `recipient`.
   - Revalidates Policy Gateway, QuoteShield (revocation/expiry TOCTOU), and Supplier Verification right before execution.
   - Advances to `SETTLEMENT_PREPARED` and queues the Cardano Preprod escrow action (never signs for the owner).
5. **Policy-Governed Escrow Lifecycle (`escrow-state-machine.ts`)**:
   - Tracks `CREATED → FUNDED → SUPPLIER_ACKNOWLEDGED → DELIVERY_PENDING → DELIVERY_CONFIRMED → RELEASE_PENDING → RELEASED` (or `DISPUTED → REFUND_PENDING → REFUNDED`) with append-only `escrow_lifecycle_events`.
6. **Audit & Receipt**: Every state change is recorded in immutable PostgreSQL tables (`policy_events`, `procurement_workflow_events`, `agent_execution_logs`, `budget_ledger_entries`, `escrow_lifecycle_events`).

## Reproducible Environment Validation

Run from the repository root:

```bash
node tools/verify-demo-readiness.mjs
```

This checks all 8 migrations, local service health (`:4000`, `:4100`, `:3000`), and external integration configuration (`GEMINI_API_KEY`, `SERPER_API_KEY`, `BLOCKFROST_PROJECT_ID`, `MIDNIGHT_INDEXER_URL`/`CONTRACT_ADDRESS`, `SUPPLIER_KYB_API_URL`) without printing any secret values.

## Honest External Integration Boundaries

- **Simulated / Internal Ledger:** LKR budgets use PostgreSQL `Internal Ledger` accounting, not external bank APIs.
- **Cardano Preprod:** Default and mandatory testnet; live lock/release/refund signing requires owner Lace CIP-30 wallet authorization (DV4).
- **Midnight Preview:** Operates in honest `LEVEL 2 — Simulated verification` until `MIDNIGHT_INDEXER_URL` and `MIDNIGHT_CONTRACT_ADDRESS` are configured.

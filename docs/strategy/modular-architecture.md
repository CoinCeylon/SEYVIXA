# SEYVIXA TrustOS — 5-Layer Modular Architecture

> **Core Positioning:** SEYVIXA is an AI-powered procurement trust infrastructure that allows autonomous agents to coordinate procurement while enforcing human authority, financial controls, privacy, and verifiable accountability.

Rather than a monolithic prototype, SEYVIXA TrustOS is structured into **five independently demonstrable, cleanly bounded layers** that preserve every existing capability while sharing one unified procurement lifecycle.

## The Five Layers

| Layer | Responsibility | Existing Modules Preserved | Integration Contract |
|---|---|---|---|
| **1. Intelligence Layer** | Multilingual requirement extraction, supplier discovery, quotation analysis, simulation & testing | IntentGuard AI, SourceX AI, TrustRAG, QuoteShield AI, ActionTwin AI, TrustArena (`services/agents`, `services/connectors`, `apps/web/app/ai/*`) | Untrusted outputs are strictly tagged and never granted direct spending or signing authority. |
| **2. Trust Layer** | Least-privilege agent permissions, HMAC-verified grants, single-use execution tickets, mandatory owner approval | Policy Gateway (`apps/api/src/policy.ts`, `grants.ts`, `actions.ts`, `execute.ts`), Live Agent Runner (`agent-runner.ts`), Workflow Orchestrator (`workflow.ts`) | Fail-closed `checkPolicy()` precedes every tool call and revalidates at execution time (TOCTOU-protected). |
| **3. Financial Control Layer** | Concurrency-safe budget enforcement, department/project internal ledger, and policy-governed Cardano escrow | BudgetGuard (`services/budget/src/guard.ts`), Internal Budget Ledger (`services/budget/src/ledger.ts`), Escrow State Machine (`escrow-state-machine.ts`), Aiken Plutus V3 Validator (`contracts/cardano/validators/escrow.ak`) | Exact-cent `BigInt` LKR accounting (`FOR UPDATE` row locks) strictly separated from Cardano Preprod `tADA` escrow. |
| **4. Privacy Layer** | Zero-knowledge supplier eligibility verification without exposing private credentials on-chain | Midnight Compact contract (`contracts/midnight/eligibility/supplier_eligibility.compact`), Preview GraphQL Verifier (`supplier-verify.ts`), Extensible KYB Verification (`supplier-verification-service.ts`) | Level 1 (Midnight Preview verified) strictly separated from Level 2 (Simulated fallback) and `MANUAL_REVIEW`. |
| **5. Accountability Layer** | Immutable audit trails, cryptographic receipts, and honest UI provenance | `policy_events`, `procurement_workflow_events`, `agent_execution_logs`, `budget_ledger_entries`, `escrow_lifecycle_events` (all DB-trigger append-only), signed `receipt.v0`, `DataProvenanceBadge` | Every decision, reservation, approval, and settlement writes an immutable PostgreSQL record with `trace_id`. |

## Unified Procurement Lifecycle

```mermaid
flowchart LR
  I["1. Intelligence Layer\nIntentGuard · SourceX · QuoteShield · ActionTwin"] --> T["2. Trust Layer\nPolicy Gateway · Agent Runner · Owner Approval"]
  T --> F["3. Financial Control Layer\nBudgetGuard · Internal Ledger · Escrow Lifecycle"]
  F --> P["4. Privacy Layer\nMidnight Eligibility · KYB Verification"]
  P --> A["5. Accountability Layer\nAppend-Only Logs · Signed receipt.v0"]
```

Each layer can be demonstrated and tested independently without weakening or disabling any other layer.

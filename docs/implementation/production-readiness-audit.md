# SEYVIXA TrustOS — Production Readiness Architecture Audit

> **Phase 1 Deliverable** | **Date:** 2026-12-10 | **Baseline:** `origin/development` (`36a8e4e`)

## 1. Executive Summary

SEYVIXA TrustOS already possesses a strong, well-tested security core: a Policy Gateway (`apps/api`), atomic PostgreSQL `BudgetGuard` (`services/budget`), six AI capabilities (`services/agents`, `apps/api/src/action-twin.ts`, `quote-shield.ts`, `sourcex-live.ts`), a Cardano Preprod Plutus V3 escrow contract (`contracts/cardano`, `services/chain`), a Midnight Preview Compact eligibility contract (`contracts/midnight`, `apps/api/src/supplier-verify.ts`), an Ed25519 receipt verifier (`tools/verifier`), and a Next.js 16 dashboard (`apps/web`).

Four production-oriented gaps remain between the current prototype and an auditable, operationally resilient autonomous procurement platform:
1. **No continuous Live Agent Runner loop** (only synchronous HTTP workflow stepping and a one-shot CLI exist).
2. **Supplier eligibility relies on a simulated Midnight issuer** with no extensible business-registration/document/risk verification provider abstraction.
3. **Budget enforcement is procurement-scoped only** (`budget_reservations`) without department/project-level ledgers, approval thresholds, or `AVAILABLE → RESERVED → APPROVED → COMMITTED → SETTLED` expenditure tracking.
4. **Cardano integration is Preprod-only** (intentionally safe for development) and lacks a formal mainnet production deployment & incident-recovery runbook.

---

## 2. Inventory of Existing Working Components (Reused Intact)

| Layer | Location | Current Status |
|---|---|---|
| **Policy Gateway & Auth** | `apps/api/src/{app,policy,actions,execute,grants,tickets,session}.ts` | **Working & Verified** (`402/402` PostgreSQL API tests pass). Owner-session enforcement, HMAC grant integrity tags, single-use execution tickets, immutable action records. |
| **Connected Workflow Orchestrator** | `apps/api/src/workflow.ts`, `migrations/0004_procurement_workflow.sql` | **Working & Verified.** 14-step owner-controlled workflow with append-only `procurement_workflow_events`, idempotency, retries, and cancellation. |
| **AI Capabilities (Frozen)** | `services/agents/src/{procurement-agent,finance-agent,intent-guard,trust-rag}.ts`, `apps/api/src/{action-twin,quote-shield,sourcex-live}.ts` | **Working & Verified.** TrustArena 25/25, SourceX Arena 15/15, ActionTwin AT-01..AT-15, QuoteShield QS-01..QS-20. |
| **Atomic BudgetGuard** | `services/budget/src/{guard,read}.ts` | **Working & Verified.** Row-locked (`SELECT ... FOR UPDATE`) PostgreSQL reservation/commit/release with idempotency keys. |
| **Cardano Preprod Escrow** | `contracts/cardano/`, `services/chain/src/`, `apps/api/src/{escrow-prepare,chain-actions,escrow-lifecycle}.ts` | **Working on Preprod** (`38/38` chain tests). Plutus V3 validator, MeshJS tx builders, tx inspection, startup reconciliation sweep, 9-state lifecycle UI. |
| **Midnight Eligibility Adapter** | `contracts/midnight/eligibility/`, `apps/api/src/supplier-verify.ts`, `migrations/0006_midnight_verifications.sql` | **Working (Level 1 Preview / Level 2 Fallback).** Fail-closed GraphQL indexer adapter, single-use challenge anti-replay, append-only `midnight_verifications`. |
| **Signed Receipts & Verifier** | `apps/api/src/receipts.ts`, `tools/verifier/` | **Working & Verified** (`21/21` verifier tests). Ed25519 `receipt.v0` generation and offline/online verification. |
| **Web Console** | `apps/web/app/**` | **Working & Verified** (`145/145` web tests, 30 routes). 5-group navigation, 6 independent AI dashboards, 3-screen procurement console. |

---

## 3. Identified Gaps, Simulated Components & Security Concerns

| Area | Current Limitation / Simulated Part | Security / Operational Risk |
|---|---|---|
| **Agent Execution** | `services/agents/src/run-workflow-cli.ts` is one-shot; no persistent background runner with crash resumption, exponential backoff, trace IDs, or structured final execution reports. | Transient failures require manual re-triggering; no durable worker lease or trace correlation across retries. |
| **Supplier Eligibility** | Midnight issuer is simulated (`SEYVIXA Demo Supplier Registry (simulated)`); no business registration/tax validation, document hash tracking, risk scoring, expiry/re-verification, or provider abstraction. | Risk of treating uploaded documents or simulated issuer checks as real KYB verification. |
| **Budget Ledger** | `budget_reservations` tracks per-procurement simulated LKR only; no department/project-level budget ledger, approval thresholds, or `SETTLED` expenditure accounting. | Cannot enforce organizational department budgets or distinguish internal ledger tracking from external bank feeds. |
| **Cardano Escrow** | Preprod testnet only; DV7 review identified validator hardening items for mainnet (`Refund` full-amount output check, `Release` double-satisfaction prevention). | Must remain Preprod-only until audited mainnet validator, hardware/HSM signing, and monitoring runbooks are satisfied. |
| **UI Labels** | Some legacy views still use generic badges without distinguishing `Internal Ledger`, `Testnet`, `Awaiting Verification`, and `Requires Configuration`. | Users could confuse simulated LKR internal ledgers or Preprod test ADA with production financial settlement. |

---

## 4. Recommended Incremental Implementation Sequence

1. **Migration `0007_production_readiness.sql`:** Additive, backward-compatible tables with append-only audit triggers for `agent_execution_sessions`, `agent_execution_logs`, `supplier_verifications`, `supplier_verification_documents`, `internal_budget_ledgers`, and `budget_ledger_entries`.
2. **Phase 2 (Live Agent Runner):** `apps/api/src/agent-runner.ts` — persistent session lifecycle (`PENDING → RUNNING → WAITING_FOR_APPROVAL → APPROVED → EXECUTING → COMPLETED / FAILED / CANCELLED`), exponential backoff retries, timeout, cancellation, resumption, trace IDs, Policy Gateway enforcement, and final execution report generation.
3. **Phase 3 (Supplier Verification):** `apps/api/src/supplier-verification-service.ts` — pluggable `SupplierVerificationProvider` interface, strict validation of Sri Lankan/international registration & tax formats, document SHA-256 evidence records, deterministic risk scoring, expiry/re-verification, and fail-closed `MANUAL_REVIEW` when no external registry API is configured.
4. **Phase 4 (Internal Budget Enforcement Ledger):** `services/budget/src/ledger.ts` — department/project-level persistent PostgreSQL ledger with `AVAILABLE → RESERVED → APPROVED → COMMITTED → SETTLED`, row-locked concurrency protection, approval thresholds, immutable append-only `budget_ledger_entries`, and clean release on rejection/cancellation.
5. **Phase 5 & 6 (Cardano Readiness + E2E Integration):** Wire API endpoints and end-to-end integration tests connecting Runner + Supplier Verification + Internal Budget Ledger + Approval + Cardano Preprod Escrow; document full mainnet checklist in `docs/implementation/cardano-production-readiness.md`.
6. **Phase 7–9 (UI Truthfulness Labels + Security + Verification):** Add explicit `Live`, `Internal Ledger`, `Testnet`, `Simulated`, `Awaiting Verification`, and `Requires Configuration` status indicators; run full PostgreSQL, budget, chain, web, and typecheck suites.

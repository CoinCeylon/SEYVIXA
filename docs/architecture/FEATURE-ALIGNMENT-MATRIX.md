# SEYVIXA — Feature Alignment Matrix

Every significant existing capability in `origin/development` (`d843d74`) classified against SEYVIXA's official vision as an **independent AI Agent Security, Privacy and Financial Commerce Platform**.

> **Preservation Policy:** Zero legacy/procurement features are deleted during realignment. Procurement-specific features are retained as SEYVIXA's flagship **AI Agent Commerce reference vertical** while core security primitives are generalized.

---

## Category A — Core Product Capabilities (Directly Serve Official Vision)

| Feature | Existing Implementation | Current Status | Missing for Official Vision | Recommended Action | Priority |
|---|---|---|---|---|---|
| **Agent Identity & Auth** | `agents` table, `apps/api/src/agent-auth.ts` (`sva_*` SHA-256 tokens, `ACTIVE`/`SUSPENDED`) | **Implemented** | Provider metadata, org ownership, self-service register/rotate/revoke HTTP APIs | Extend `agents` table + add `/api/agents` lifecycle routes | **P0** |
| **Permission & Grant Management** | `agent_grants`, `grants.ts` (HMAC-SHA256 tags, scopes, spend limits, expiry, revocation), `POST /api/agents/:id/grants` | **Implemented** | Generic resource/verb scopes (`read`/`write`/`delete`/`share`/`spend`), time windows, ABAC | Generalize scope grammar while keeping existing scopes valid | **P0** |
| **Policy Enforcement Engine** | `apps/api/src/policy.ts` (`checkPolicy` → `ALLOW`/`DENY`/`APPROVAL_REQUIRED`, `payroll.csv` block), `POST /api/actions/evaluate` | **Implemented** | `RESTRICT` decision (redaction/capping), dynamic tool policies, risk-tier rules | Extend `checkPolicy()` with pluggable tool/risk policies | **P0** |
| **Secure Execution Gateway** | `execute.ts` (single-use tickets, TOCTOU), `POST /api/actions/execute`, `services/connectors` (DNS-pinned SSRF proxy) | **Partially Implemented** | Generic Tool Registry, external adapter/MCP/SDK gateway, output DLP/redaction | Build Tool Registry + controlled proxy adapter interface | **P1** |
| **Dry-Run Action Simulator** | `apps/api/src/action-twin.ts` (`POST /api/actions/simulate`), `/ai/actiontwin` | **Implemented** | Generalize beyond procurement/escrow to any registered tool action | Reuse as universal pre-execution policy & impact simulator | **P1** |
| **Human-in-the-Loop Approval** | `POST /api/approvals`, `agent-runner.ts` (`WAITING_FOR_APPROVAL`, TOCTOU revalidation) | **Implemented** (financial) | Generic approval queue for non-financial sensitive actions (data share, delete, policy edit) | Add generic approval entity alongside existing COSE escrow approvals | **P1** |
| **Tamper-Evident Audit & Monitoring** | `policy_events`, `agent_execution_logs`, `budget_release_outbox_audit`, `receipt.v0`, `/ai/trustrag`, `/security/audit` | **Implemented** | Cross-agent activity dashboard, behavioral anomaly alerts, exportable JSON/CSV compliance reports | Build centralized Agent Activity & Risk Intelligence console | **P2** |
| **Security Test Harness** | `TrustArena` (`/ai/trustarena`), `services/agents` red-team suites | **Implemented** | Automated adversarial test runs against generic registered tools | Keep as built-in AI Agent Security verification harness | **P2** |

---

## Category B — Supporting Infrastructure

| Feature | Existing Implementation | Current Status | Recommended Action | Priority |
|---|---|---|---|---|
| **PostgreSQL Persistence & Migrations** | `0001`–`0010` additive SQL migrations, `poolTransaction(pool)` | **Implemented** | Reuse; keep all future schema evolutions additive | **P0** |
| **Owner Session Auth** | `owner-auth.ts` (`HttpOnly` `sva_session`), `/login` | **Implemented** | Extend with multi-user Organization/RBAC in Phase 2 | **P1** |
| **Cryptographic & Canonical Primitives** | `packages/shared` (RFC 8785, SHA-256, HMAC-SHA256, Zod) | **Implemented** | Reuse directly across all new modules | **P0** |
| **Agent Execution Session Engine** | `apps/api/src/agent-runner.ts` (`trc_*` traces, backoff retries, crash recovery) | **Implemented** | Decouple `procurement_id` (make nullable) so any agent task gets durable traces | **P1** |

---

## Category C — Financial Execution Infrastructure (AI Agent Commerce)

| Feature | Existing Implementation | Current Status | Missing for Official Vision | Recommended Action | Priority |
|---|---|---|---|---|---|
| **Atomic Budget Enforcement** | `services/budget/src/guard.ts` (`BudgetGuard`), `ledger.ts` (`InternalBudgetLedger` + `reservation_group_id`) | **Implemented** | Per-agent daily/monthly spend caps, per-tx caps, decoupling from mandatory `procurement_id` | Elevate into reusable **Financial Authorization Service** | **P1** |
| **Durable Reservation Recovery** | `apps/api/src/budget-recovery.ts`, `0010_budget_release_outbox.sql` (PR #211) | **Implemented** | Generalize `procurement_id` to nullable `subject_id` / `action_id` | Reuse as core financial recovery backbone (see `PR-209-ARCHITECTURE-ALIGNMENT.md`) | **P1** |
| **Policy-Governed Escrow & Cardano** | `escrow-state-machine.ts` (`0008`), `contracts/cardano/validators/escrow.ak`, `services/chain` | **Implemented** (Preprod prototype) | Live Preprod DV4 signing; optional use only for high-value agent commerce | Retain as optional high-trust settlement rail; never force onto every payment | **P2** |

---

## Category D — Legacy / Procurement-Specific Functionality (Retain as Reference Vertical)

| Feature | Existing Implementation | Relationship to Official Vision | Recommended Action | Priority |
|---|---|---|---|---|
| **Procurement Request & Workflow** | `procurements`, `workflow.ts`, `/workspace`, `/trust`, `/settlement` | Reference vertical demonstrating SEYVIXA governing autonomous commerce | **Retain intact** as "Commerce Demo / Reference Vertical"; do not delete | **P3** |
| **Supplier Discovery & Verification** | `SourceX` (`/ai/sourcex`), `supplier-verification-service.ts`, `Midnight` eligibility (`supplier-verify.ts`) | Demonstrates privacy-preserving counterparty verification for agent commerce | **Retain intact**; expose Midnight privacy proofs as reusable Privacy Layer primitive | **P2** |
| **Quotation Integrity** | `QuoteShield` (`quote-shield.ts`, Ed25519 signed revisions, `/ai/quoteshield`) | Demonstrates cryptographic anti-tampering & prompt-injection defense on external untrusted docs | **Retain intact**; generalize pattern to signed external tool payloads | **P2** |
| **Multilingual Procurement Parser** | `IntentGuard` (`/ai/intentguard` EN/TA/SI) | Demonstrates intent extraction before policy evaluation | **Retain intact** inside Intelligence/Commerce showcase | **P3** |

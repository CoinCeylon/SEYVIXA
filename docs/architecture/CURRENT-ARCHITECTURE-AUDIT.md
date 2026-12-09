# SEYVIXA — Current Architecture Audit (Evidence-Based)

- **Audited Branch / Commit:** `origin/development` (`d843d74`, includes merged PR #208 `01409d5` and PR #211 `7f281ba`)
- **Database Migrations Present:** `0001_init.sql` through `0010_budget_release_outbox.sql` (10 additive PostgreSQL migrations)
- **Automated Verification Baseline:** 755 passing tests across 7 workspace packages (`@seyvixa/api`: 431, `@seyvixa/budget`: 28, `@seyvixa/shared`: 64, `@seyvixa/agents`: 34, `@seyvixa/connectors`: 16/17, `@seyvixa/chain`: 37/38, `@seyvixa/web`: 145 + `next build` 30 static routes).

---

## 1. Existing System Inventory

| Layer | Actual Implementation (Source Evidence) | Status |
|---|---|---|
| **Monorepo & Shared Primitives** | `packages/shared` (RFC 8785 canonical JSON, SHA-256 hashing, HMAC-SHA256 grant integrity tags, Zod schemas, typed API client) | **Implemented** |
| **API Gateway & Auth** | `apps/api/src/app.ts` (18 HTTP routes), `owner-auth.ts` (`HttpOnly` `sva_session` cookie), `agent-auth.ts` (SHA-256 hashed `sva_*` bearer tokens, `ACTIVE`/`SUSPENDED` agent check) | **Implemented** |
| **Policy & Grant Engine** | `apps/api/src/policy.ts` (`checkPolicy` → `ALLOW`/`DENY`/`APPROVAL_REQUIRED`, hard `payroll.csv` block), `grants.ts` (HMAC-verified least-privilege scopes, spend limits, expiry, revocation), `POST /api/actions/evaluate` | **Implemented** (procurement tool set) / **Partially Implemented** (general-purpose tools) |
| **Execution Gateway & Simulator** | `apps/api/src/execute.ts` (single-use execution tickets, TOCTOU checks), `connector-client.ts` (SSRF-hardened DNS-pinned proxy in `services/connectors`), `action-twin.ts` (`POST /api/actions/simulate`, pure read-only dry-run) | **Implemented** (Serper/file/escrow) / **Designed but not implemented** (generic tool registry & external SDKs) |
| **Agent Runner & Orchestration** | `apps/api/src/agent-runner.ts` (`agent_execution_sessions`, `trc_*` trace IDs, TOCTOU approval revalidation, `FOR UPDATE`, crash recovery), `workflow.ts` (`POST /api/procurements/:id/workflow` with real `poolTransaction(pool)`) | **Implemented** (wired to procurement workflow) |
| **Financial Control & Recovery** | `services/budget/src/guard.ts` (`BudgetGuard` `FOR UPDATE` locks), `ledger.ts` (`InternalBudgetLedger` with `reservation_group_id`), `apps/api/src/budget-recovery.ts` (`0010_budget_release_outbox.sql` transactional outbox + `reconcileBudgetReservations`), `escrow-state-machine.ts` (`0008_escrow_lifecycle.sql`) | **Implemented** (PostgreSQL Internal Ledger + durable outbox) |
| **Blockchain & Privacy** | `contracts/cardano/validators/escrow.ak` (Aiken Plutus V3 Preprod buyer-controlled escrow), `services/chain`, `contracts/midnight/eligibility/supplier_eligibility.compact`, `supplier-verify.ts` (Preview GraphQL verifier + honest `LEVEL 2` fallback), `receipts.ts` (`receipt.v0`) | **Partially Implemented** (live Preprod DV4 signing & live Midnight Preview credentials pending) |
| **Web Dashboard** | `apps/web` (Next.js 16 App Router, 30 routes: 3 operational screens `/workspace`, `/trust`, `/settlement`, 6 AI module pages `/ai/*`, `DataProvenanceBadge`, `DemoModeGuide`) | **Implemented** (procurement-centric IA; needs agent-control-plane elevation) |

---

## 2. Core Architectural Strengths

1. **Non-Bypassable Server-Side Trust Model:** `checkPolicy()`, HMAC-signed grants, single-use execution tickets, and TOCTOU revalidation are enforced exclusively in `apps/api`. Zero `sva_` tokens exist in `apps/web`.
2. **Database-Enforced Immutability:** Append-only PostgreSQL `BEFORE UPDATE OR DELETE` triggers protect `actions`, `supplier_signing_keys`, `quote_revisions`, `procurement_workflow_events`, `sourcex_search_runs`, `midnight_verifications`, `agent_execution_logs`, `budget_ledger_entries`, `supplier_verification_documents`, `escrow_lifecycle_events`, and `budget_release_outbox_audit`.
3. **Production-Grade Financial Concurrency & Crash Recovery:** `poolTransaction(pool)` + `SELECT ... FOR UPDATE` + transactional outbox (`0010_budget_release_outbox.sql`) prevent overspending, duplicate settlement, and orphaned reservations.

---

## 3. Core Architectural Gaps (Against the Official Vision)

1. **Procurement-Coupled Data Model:** `budget_reservations`, `budget_release_outbox`, `actions`, and `agent_execution_sessions` all require `procurement_id NOT NULL REFERENCES procurements(id)` — blocking non-procurement AI agent tasks (e.g., email/file/API/SaaS-booking governance).
2. **Missing Multi-Provider Agent Registry & Lifecycle APIs:** No HTTP endpoints to register, rotate credentials, pause, or list connected external agents (ChatGPT, Claude, Gemini, MCP clients) with provider metadata or organization/team scoping.
3. **No Generic Tool Registry or `RESTRICT` Policy Verdict:** Tools are hardcoded (`SUPPLIER_SEARCH`, `QUOTE_READ`, `FILE_READ`, `PROPOSE_PURCHASE`, `ESCROW_*`). No dynamic tool registration, generic API proxy, or output redaction (`RESTRICT`).
4. **No Generic Human Approval Queue for Non-Financial Actions:** `POST /api/approvals` is coupled to Cardano `ESCROW_*` COSE signatures; non-financial high-risk actions (sharing confidential docs, deleting resources, policy changes) need a general approval workflow.
5. **No Organization / Multi-User RBAC:** Currently single-owner (`owner`) model; enterprise multi-tenant organizations, teams, and delegated approvers are **Not Implemented**.
6. **Limited Behavioral Risk Intelligence:** Prompt-injection checks exist in QuoteShield/SourceX, but cross-agent anomaly detection (rate spikes, repeated denials, escalation patterns) and SIEM export are **Proposed / Not Implemented**.

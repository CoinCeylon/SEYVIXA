# SEYVIXA — Phased Development Roadmap (Incremental Realignment)

> **Strategy:** Evolve SEYVIXA incrementally from its proven, tested security & financial core (`origin/development` `d843d74`, 755 passing tests) into a full multi-provider **AI Agent Security, Privacy & Financial Commerce Platform**—without breaking existing functionality or doing big-bang rewrites.

---

## Phase 1 — Product & Architecture Alignment (`Current Stage — Complete upon PR Review`)
- **Deliverables:** Complete `docs/architecture/` package (Vision, Current Audit, Feature Alignment Matrix, Target Architecture, Security Model, Roadmap, PR #209 Alignment).
- **Acceptance Criteria:** Product owner reviews and approves target module boundaries, scope grammar, and procurement-to-commerce decoupling decisions before schema changes begin.

## Phase 2 — Security Foundation (Modules 1, 2 & 3)
- **Scope:**
  - Extend `agents` table with `owner_id`, `provider`, `integration_type`, `description`, `last_seen_at`; add `/api/agents` CRUD, credential rotation, and instant kill-switch (`SUSPEND`/`REVOKE`).
  - Generalize `agent_grants` scopes beyond procurement (`files:read`, `email:send`, `api:call`, `commerce:spend`, time windows) while preserving 100% backward compatibility with existing scopes.
  - Add `RESTRICT` verdict to `checkPolicy()` (bounded/redacted execution) and Organization/Team RBAC foundation.
- **Acceptance Criteria:** An owner can register 2+ distinct agents (e.g., Claude & Gemini), assign different least-privilege scopes, suspend one instantly, and verify fail-closed `403/DENY` in real PostgreSQL tests.

## Phase 3 — Controlled Agent Execution (Modules 4 & 5)
- **Scope:**
  - Build **Tool Registry** (`tools` table + `/api/tools`) allowing owners to register external APIs/adapters with schema validation, rate limits, and isolated server-side credentials.
  - Ship **SEYVIXA MCP Proxy Server** (for Claude/Cursor/MCP clients) and a lightweight **TypeScript Agent SDK** (for OpenAI/Gemini/custom agents).
  - Add Privacy & DLP response filter (`RESTRICT` redaction of secrets/PII before returning tool outputs to agents).
- **Acceptance Criteria:** At least 2 verified external integrations (e.g., MCP File/API adapter + existing Serper/Commerce connector) execute end-to-end through `/api/actions/evaluate` → `/api/actions/execute` with output redaction and zero credential exposure.

## Phase 4 — Generalized Human Approval & Financial Commerce Control (Modules 6 & 7)
- **Scope:**
  - Generalize `POST /api/approvals` to support non-financial sensitive actions (document sharing, deletion, policy changes) alongside existing COSE Cardano approvals.
  - Decouple `budget_reservations`, `budget_release_outbox`, and `agent_execution_sessions` from mandatory `procurement_id` (`procurement_id` nullable + generic `subject_type` / `action_id` binding).
  - Add per-agent daily/monthly spend limits and per-transaction caps in `services/budget`.
- **Acceptance Criteria:** A non-procurement AI agent financial action (e.g., SaaS/API purchase) reserves budget, pauses for human approval, executes or releases via the durable outbox on failure/cancel, and passes full concurrency tests.

## Phase 5 — Monitoring, Audit & Risk Intelligence (Modules 8 & 9)
- **Scope:**
  - Elevate the Web Dashboard navigation so **AI Agent Control Plane** (`Agents`, `Permissions`, `Approvals`, `Activity & Audit`, `Financial Controls`, `Risk Alerts`) is primary, with the existing Procurement Commerce suite preserved cleanly as a vertical workspace.
  - Add behavioral risk detectors (repeated `DENY` bursts, spend-limit probing, off-hours spikes) and exportable JSON/CSV compliance audit reports.
- **Acceptance Criteria:** Dashboard answers all 7 audit questions (*which agent, whose authority, which policy, which resource, approval required, result, timestamp*) with exportable reports and live alert generation.

## Phase 6 — Production Readiness & Ecosystem Expansion
- **Scope:** Load/concurrency soak testing, OpenTelemetry metrics/tracing, KMS/Vault secret integration, live Cardano Preprod DV4 & Midnight Preview Level 1 completion, and external institutional pilot execution.
- **Acceptance Criteria:** Zero critical/high security findings in external penetration test, documented disaster-recovery runbooks, and verified SLOs.

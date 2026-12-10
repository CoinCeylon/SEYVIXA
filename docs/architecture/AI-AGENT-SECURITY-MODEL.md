# SEYVIXA — AI Agent Security & Threat Model

> **Core Security Premise:** Assume every AI agent can be manipulated by prompt injection, compromised via untrusted tool outputs, or mistaken. **Authorization is enforced exclusively by SEYVIXA's trusted backend infrastructure—never by the AI model itself.**

---

## 1. Trust Boundaries

1. **Untrusted Zone:** External LLMs, connected AI agents (`sva_*` callers), external websites, supplier PDFs/quotations, scraped HTML, and tool response payloads.
2. **Trusted Control Plane (`apps/api` + PostgreSQL):** Owner authentication (`HttpOnly` `sva_session`), `checkPolicy()`, HMAC-verified `agent_grants`, single-use execution tickets, `BudgetGuard` + `InternalBudgetLedger`, `budget_release_outbox`, and append-only PostgreSQL audit triggers.
3. **Isolated Execution Edge (`services/connectors`, `services/chain`):** Server-side API credentials (never exposed to browser or agents), DNS-pinned SSRF-protected HTTPS fetches, and owner-signed CIP-30 Cardano Preprod transactions (server never holds or uses owner signing keys).

---

## 2. Attack Scenarios, Mitigations & Current Status

| Threat Scenario | Defense-in-Depth Mitigation | Current Implementation Status |
|---|---|---|
| **T1 — Prompt Injection / Indirect Tool Hijacking** (malicious webpage or quote instructs agent to exfiltrate `payroll.csv` or wire funds) | Constrained tool scopes, hard server-side `PROTECTED_RESOURCE` (`payroll.csv`) block, single-use tickets bound to canonical `action_hash`, mandatory human approval for financial/sensitive actions, escaped plain-text UI rendering, QuoteShield injection scanner. *(Never relies on keyword filtering alone.)* | **Implemented** (current tools) · **Proposed** (generic DLP/output redaction `RESTRICT`) |
| **T2 — Confused Deputy / Privilege Escalation** (agent tries to approve its own action, raise its spend limit, or claim another owner's resource) | Agent bearer tokens receive `401` on all owner-session routes (`/api/approvals`, `/api/procurements/:id/workflow`, `/api/agents/:id/grants`); owner identity derived strictly from server session or procurement row; HMAC-SHA256 tag detects DB grant tampering (`GRANT_INTEGRITY_FAILED`). | **Implemented & Verified** (`WF-02`, `P0-2`, `P1`) |
| **T3 — TOCTOU Authorization Bypass** (agent suspended, grant revoked, quote expired, or supplier rejected between approval request and execution) | `SELECT ... FOR UPDATE` row locks + mandatory execution-time revalidation in `execute.ts`, `agent-runner.ts` (`decideAgentExecutionSession`), and `workflow.ts` (`approve`). | **Implemented & Verified** (`QS-16/17`, `VULN-3a..3e`) |
| **T4 — Concurrent Budget Overspend & Reservation Replay** (parallel agent calls racing against budget ceiling or cross-owner idempotency probing) | PostgreSQL `SELECT ... FOR UPDATE` row locks in `BudgetGuard` & `InternalBudgetLedger`, independent `reservation_group_id` (`0009`), strict owner/ledger/procurement/stage validation on idempotency replay (`VULN-1`). | **Implemented & Verified** (`ledger-security.test.ts`, `WF-TX-4`) |
| **T5 — Crash-Induced Reservation Leak / Partial State** (process crashes after DB commit before external budget release) | Transactional outbox (`0010_budget_release_outbox.sql`) committed atomically with workflow state + 2-phase `FOR UPDATE SKIP LOCKED` lease worker + startup recovery sweep + owner-scoped reconciliation. | **Implemented & Verified** (`BR-01`..`BR-09`) |
| **T6 — SSRF & Credential Leakage** (agent tricks connector into hitting `169.254.169.254` or internal hosts; browser leaking `sva_` tokens) | DNS-pinned HTTPS validation & private-IP block in `services/connectors`; `SEC-02` automated test enforces zero `sva_` tokens in `apps/web`; secrets stored server-side only. | **Implemented & Verified** (`sourcex-live.test.ts`, `SEC-02`) |
| **T7 — Audit Tampering** (compromised actor attempts to rewrite or delete audit history) | PostgreSQL `BEFORE UPDATE OR DELETE` append-only triggers on all 10 audit/evidence tables. | **Implemented & Verified** |

---

## 3. Residual Risks & Honest Limitations

1. **Multi-Tenant Organization RBAC:** Currently single-owner isolation (`owner_id`). Fine-grained team roles (Org Admin, Security Officer, Delegated Approver) are **Not Implemented** yet.
2. **Behavioral Anomaly Detection:** Repeated denials and spend spikes are logged in `policy_events`, but automated real-time alerting and auto-suspension rules are **Proposed** (Phase 5).
3. **External Provider Trust:** SEYVIXA cannot prevent an AI agent from bypassing SEYVIXA if the user separately hands that agent raw API keys outside SEYVIXA's gateway—credential isolation requires storing external tool credentials exclusively inside SEYVIXA's vault/gateway.
4. **On-Chain Escrow Custody:** Cardano Preprod validator (`escrow.ak`) remains a buyer-controlled prototype until an audited multisig Plutus V3 upgrade is deployed.

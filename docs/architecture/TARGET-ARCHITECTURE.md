# SEYVIXA — Target Modular Architecture (9-Module Control Plane)

SEYVIXA is architected as an independent **AI Agent Security, Privacy & Financial Commerce Control Plane** sitting between any supported AI agent and protected tools, data, and financial rails.

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
  subgraph Agents["External & Connected AI Agents (Untrusted)"]
    A1["ChatGPT / OpenAI Adapter"]
    A2["Claude / MCP Client"]
    A3["Gemini / Custom Agent SDK"]
  end

  subgraph ControlPlane["SEYVIXA Trusted Control Plane (Server-Side)"]
    M1["M1: Agent Identity & Registry"]
    M2["M2: Permission Management"]
    M3["M3: Policy Enforcement Engine\n(ALLOW / DENY / REQUIRE_APPROVAL / RESTRICT)"]
    M4["M4: Secure Execution Gateway\n(Tool Registry · Tickets · Rate Limit · SSRF Proxy)"]
    M5["M5: Privacy & Data Protection\n(DLP · Redaction · Midnight ZK)"]
    M6["M6: Human-in-the-Loop Approval"]
    M7["M7: Financial Commerce Control\n(Spend Caps · BudgetGuard · Internal Ledger · Outbox · Escrow)"]
    M8["M8: Monitoring & Immutable Audit"]
    M9["M9: Risk Detection & Security Intelligence"]
  end

  subgraph Targets["Protected External Systems"]
    T1["Files & Docs / SaaS APIs"]
    T2["Email & Messaging"]
    T3["Commerce & Payment / Cardano Preprod Escrow"]
  end

  Agents -->|"Authenticated Tool Call (sva_*)"| M4
  M4 --> M1
  M4 --> M3
  M3 --> M2
  M3 --> M7
  M3 --> M9
  M3 -->|"REQUIRE_APPROVAL"| M6
  M6 -->|"Human Decision (HttpOnly Session)"| M4
  M4 --> M5
  M5 --> Targets
  M4 --> M8
  M3 --> M8
  M7 --> M8
```

---

## 2. Agent Registration & Permission Lifecycle

```mermaid
sequenceDiagram
  participant User as Human Owner / Org Admin
  participant Reg as M1: Agent Registry
  participant Perm as M2: Permission Engine
  participant Audit as M8: Immutable Audit

  User->>Reg: Register Agent (name, provider, integration_type)
  Reg-->>User: Return one-time sva_* credential (SHA-256 stored only)
  User->>Perm: Issue least-privilege Grant (scopes, resources, spend_limit, expires_at)
  Perm->>Perm: Compute HMAC-SHA256 integrity tag
  Perm->>Audit: Record GRANT_ISSUED event
  Note over User,Reg: Compromise / Offboarding
  User->>Reg: Suspend Agent / Revoke Grant
  Reg->>Audit: Record AGENT_SUSPENDED / GRANT_REVOKED (immediate fail-closed)
```

---

## 3. Tool Execution & Policy Enforcement Lifecycle

```mermaid
sequenceDiagram
  participant Agent as Connected AI Agent
  participant GW as M4: Execution Gateway
  participant Pol as M3: Policy Engine
  participant Priv as M5: Privacy & DLP
  participant Tool as External Tool / Adapter
  participant Audit as M8: Audit Trail

  Agent->>GW: Invoke registered tool (tool, resource, params)
  GW->>Pol: Evaluate (agent_id, owner_id, tool, resource, params, risk)
  alt Unauthorized / Out-of-Scope / Protected File
    Pol-->>GW: DENY (reason_code)
    GW->>Audit: Append DENY event
    GW-->>Agent: 403 / DENY (no tool call executed)
  else High-Risk / Sensitive Action
    Pol-->>GW: REQUIRE_APPROVAL
    GW->>Audit: Append APPROVAL_REQUIRED
    GW-->>Agent: Pending human approval ID
  else Authorized
    Pol-->>GW: ALLOW (or RESTRICT) + single-use execution ticket
    GW->>Tool: Execute via isolated server-side credentials (SSRF-pinned)
    Tool-->>GW: Raw response (tagged untrusted)
    GW->>Priv: Redact secrets/PII if RESTRICT
    GW->>Audit: Append EXECUTED event with trace_id
    GW-->>Agent: Sanitized response
  end
```

---

## 4. Human Approval Lifecycle

```mermaid
stateDiagram-v2
  [*] --> PENDING_APPROVAL : Policy returns REQUIRE_APPROVAL
  PENDING_APPROVAL --> EXPIRED : Approval TTL elapsed (auto-deny)
  PENDING_APPROVAL --> REJECTED : Human rejects (release any reservation)
  PENDING_APPROVAL --> APPROVED : Human approves (bound to exact action_hash)
  APPROVED --> REVALIDATING : Immediately before execution (TOCTOU check)
  REVALIDATING --> BLOCKED : Agent suspended / grant revoked / quote expired
  REVALIDATING --> EXECUTING : All live security invariants pass
  EXECUTING --> COMPLETED : Executed + immutable audit & receipt
  EXECUTING --> FAILED : Safe compensation via durable outbox
```

---

## 5. Financial Authorization Lifecycle

```mermaid
flowchart LR
  Req["Agent Financial Action\n(agent_id, owner_id, amount)"] --> Lim["Check Agent & Org Spend Limits\n(per-tx · daily · monthly)"]
  Lim -->|"Exceeds"| Deny["DENY (SPEND_LIMIT_EXCEEDED)"]
  Lim -->|"Within Limit"| Res["Atomic Reservation (FOR UPDATE)\nBudgetGuard + Internal Ledger\n(reservation_group_id)"]
  Res -->|"Insufficient"| DenyB["DENY (BUDGET_EXCEEDED)"]
  Res --> App["Mandatory Human Approval\n(bound to amount, recipient, action_hash)"]
  App -->|"Rejected / Cancelled / Failed"| Outbox["Transactional Outbox\n(0010_budget_release_outbox)\n-> Idempotent Release"]
  App -->|"Approved & Revalidated"| Exec["Authorized Execution\n(API Payment or Cardano Preprod Escrow)"]
  Exec --> Settle["Ledger: APPROVED -> COMMITTED -> SETTLED\n+ Signed receipt.v0"]
```

---

## 6. Security Monitoring & Audit Lifecycle

```mermaid
flowchart LR
  Events["Policy Decisions · Tool Calls · Approvals · Ledger Transitions · Outbox Events"] --> PG["Append-Only PostgreSQL Tables\n(BEFORE UPDATE/DELETE Triggers)"]
  PG --> Risk["M9: Risk Intelligence\n(Repeated Denies · Injection Flags · Spend Anomalies)"]
  Risk --> Alert["Security Alerts & Auto-Suspend Recommendation"]
  PG --> Dash["M8: Centralized Agent Activity Console\n(Who · Which Agent · Which Policy · Result · Timestamp)"]
  PG --> Export["Compliance Export (JSON / CSV) & Cryptographic Receipts"]
```

---

## 7. Integration Strategy (Honest & Realistic)

SEYVIXA does **not** claim invisible network-level interception of arbitrary cloud LLMs. Supported integration patterns are:
1. **REST Gateway API (`Implemented`):** Agents call `/api/actions/evaluate` and `/api/actions/execute` with `sva_*` bearer tokens.
2. **Model Context Protocol (MCP) Proxy Server (`Proposed — Phase 3`):** Drop-in MCP gateway for Claude Desktop, Cursor, and MCP-compatible agents wrapping external tools behind SEYVIXA's policy engine.
3. **TypeScript / Python Agent Tool SDK (`Proposed — Phase 3`):** Decorator/wrapper for OpenAI Function Calling, Gemini Tools, and LangGraph tools that routes every tool call through SEYVIXA.

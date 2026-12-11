# SEYVIXA TrustOS — Business Model & Viability One-Pager (T10.3)

> **Document Status:** Submission-Ready One-Pager (UniHack 2026 Submission — aligned with 11 Dec evidence & Blueprint §15–16)  
> **Task ID:** T10.3 | **Blueprint Reference:** Section 15.3, Section 15.4, Section 15.5, Section 16  
> **Honesty & Discipline Rule:** All pricing points, revenue forecasts, and willingness-to-pay figures are explicitly labelled as **[Assumptions to validate through interviews]** per Blueprint §15.3. No fabricated market numbers or unverified interview claims are included.

---

## 1. Executive Summary & Problem Framing

Small and medium hospitality businesses (hotels, guesthouses, boutique resorts) increasingly seek to delegate repetitive, time-consuming procurement tasks (supplier discovery, quote gathering, item specification comparisons) to autonomous AI agents. However, business owners cannot safely grant AI agents unrestricted financial or operational authority:
1. **Financial Risk:** An agent may overcommit funds, book duplicate orders, or exceed seasonal procurement budgets.
2. **Security & Prompt Injection Risk:** Malicious instructions hidden in untrusted third-party quotes (e.g., prompt injection) can hijack an LLM to exfiltrate private business files or initiate unauthorised transactions.
3. **Dispute & Audit Vulnerability:** Verbal, chat-based, or off-chain agent orders leave zero tamper-evident cryptographic proof for auditors or supplier disputes.

**SEYVIXA TrustOS** provides an independent trust boundary between AI agents and real-world execution. The model is allowed only to *propose*; an out-of-model policy gateway enforces strict owner permissions and budget bounds, Midnight verifies private supplier credentials, Cardano holds funds in conditional escrow, and a standalone cryptographic receipt guarantees tamper-evident accountability.

---

## 2. Customer & User Personas

| Dimension | Description |
|---|---|
| **Target Customer** | Small-to-medium hospitality and tourism enterprises (boutique hotels, guesthouses, small restaurant chains) managing recurring supplier procurement. |
| **Payer** | The business owner, general manager, or managing director holding financial checkbook authority. |
| **Operator / User** | Business owner or procurement manager overseeing autonomous Procurement and Finance AI agents via the 3-screen SEYVIXA web workspace. |
| **Beneficiaries** | Verified suppliers receiving fast, escrow-backed settlement; business owners gaining oversight without micro-managing quote collection. |

---

## 3. Value Proposition

1. **Autonomous Work Without Uncontrolled Risk:** Owners safely delegate time-consuming supplier research to AI agents without handing over credit cards, private keys, or internal file access.
2. **Deterministic Financial Safety:** Atomic, database-level budget reservation guards prevent budget race conditions and accidental overspending across multiple concurrent agents.
3. **Independent Cryptographic Accountability:** Every owner approval, supplier verification, and escrow settlement produces an open, verifiable v0 receipt that can be verified independently of SEYVIXA's servers.
4. **Zero-Knowledge Privacy:** Midnight ZK proofs allow suppliers to demonstrate credential validity (tax compliance, standards certification) without leaking commercial secrets or pricing agreements.

---

## 4. Revenue Model (Blueprint §15.3)

| Element | Description | Validation Status |
|---|---|---|
| **Core Revenue** | Tiered monthly SaaS subscription per active procurement workflow or connected agent: <br>• *Starter:* 1 workflow, 2 agents (e.g., ~$25–$45/mo / LKR equivalent) <br>• *Growth:* Up to 5 workflows, unlimited agent proposals (e.g., ~$75–$120/mo / LKR equivalent) | **[Price to validate through discovery interviews]** |
| **Usage / Escrow Fee** | Small percentage or flat fee (e.g., 0.25%–0.50% or fixed fee per completed escrow settlement) for on-chain anchoring and verifiable receipt issuance. | **[To validate through discovery interviews & supplier feedback]** |
| **Enterprise / Custom** | Private deployment, custom policy modules, integration with enterprise ERPs (future Stage 2/3). | Long-term roadmap assumption |

---

## 5. Cost Structure

| Cost Category | Description | Primary Drivers |
|---|---|---|
| **Infrastructure & Hosting** | Fastify policy gateway API, Next.js web frontend, managed PostgreSQL database with row-locking capability. | Modest cloud compute costs (scalable Docker/Kubernetes container deployments). |
| **On-Chain Transaction Fees** | Cardano L1 transaction fees for locking, releasing, and refunding escrow UTxOs; Midnight ZK proof verification gas/fees. | Deterministic and minimal per purchase transaction (Cardano Preprod testnet in prototype; predictable micro-fee on mainnet). |
| **LLM Inference Costs** | API tokens for the Procurement Agent during quote summarization and comparison. | Bounded by caching, small context windows, and structured JSON output schemas (`@seyvixa/shared`). |
| **Security & Cryptography Maintenance** | Regular Aiken smart contract audits, receipt key rotation infrastructure, verifier CLI maintenance. | High upfront engineering audit investment, low incremental operational cost. |
| **Support & Onboarding** | Owner onboarding, wallet setup guidance (CIP-30 Lace/Eternl integration), customer support. | Scales linearly with customer count. |

---

## 6. Adoption Path (Blueprint §15.4)

SEYVIXA follows a structured 3-stage market adoption roadmap:

```
┌─────────────────────────────────┐
│ Stage 1: Hosted MVP Web App     │  • Single purchasing workflow (hotel procurement)
│ (UniHack 2026 Focus)            │  • Web app (3 screens), policy gateway, Cardano escrow, Midnight ZK
└────────────────┬────────────────┘
                 ▼
┌─────────────────────────────────┐
│ Stage 2: TrustOS Agent SDK      │  • Standalone SDK & gateway API for external AI frameworks (LangChain, AutoGen)
│ (Developer & Enterprise)        │  • Open receipt spec v0 emitted for arbitrary protected tools
└────────────────┬────────────────┘
                 ▼
┌─────────────────────────────────┐
│ Stage 3: Supplier Credential Net│  • Decentralized supplier registry on Midnight with reusable credentials
│ (Ecosystem Network Effect)      │  • Multi-party escrow, automated delivery oracle attestation
└─────────────────────────────────┘
```

1. **Stage 1 (Current Prototype):** Hosted approval and escrow web application for one concrete purchasing workflow (hospitality guest kit procurement). Demonstrates end-to-end security, wallet approval, and receipt verification.
2. **Stage 2 (B2B Platform):** Developer SDK and open API enabling third-party agent frameworks and software agents to route protected real-world actions through the policy gateway and emit verifiable receipts.
3. **Stage 3 (Ecosystem Network):** Reusable decentralized supplier credential registry on Midnight. Once suppliers hold verifiable credentials from recognized issuers, any buyer's agents can verify them instantly without proprietary integration.

---

## 7. Honest Limits & Governance Disclosures (Blueprint §15.5 & §16)

To maintain absolute academic and commercial integrity:
- **Small Sample Discovery:** Initial discovery interviews represent targeted exploratory discussions with local operators, not broad statistical market validation.
- **Physical Delivery Attestation:** The Cardano escrow smart contract holds and releases funds based on buyer or designated attestor cryptographic authorization; it cannot physically inspect delivered goods at the loading dock.
- **Simulated Credential Issuer:** In the prototype demonstration, Midnight Preview Level 1 ZK proofs are verified through the gateway (`POST /api/suppliers/:id/verify`), while supplier credentials originate from a simulated issuer registry (`contracts/midnight/demo-credentials/`, labelled `"Midnight eligibility proof (simulated issuer)"`), and offline `tools/verifier` Check 6 stays an honest note under D73. Production deployment requires integration with recognized commercial registries.
- **Enforcement Scope Boundary:** The MVP exclusively controls and audits **autonomous AI agents**. Enforcing the exact same policy gateway constraints on human staff and legacy software accounts is the designated Stage 2 expansion.
- **Test Networks & Zero Monetary Value:** All blockchain operations run strictly on **Cardano Preprod** and **Midnight Preview**. Test ADA has zero monetary value and does not constitute payment for simulated LKR budgets. There is no automated conversion or fiat exchange rate.
- **Buyer-Controlled Prototype:** The Cardano escrow is a buyer-controlled prototype with validator-enforced timeouts and refunds, not a neutral dispute-resolving arbitration institution.

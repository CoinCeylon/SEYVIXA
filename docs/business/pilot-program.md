# SEYVIXA TrustOS — Institutional Pilot Programme

> **Status:** Programme design complete; **0** active customer pilots signed to date.

## Pilot Objective
Demonstrate SEYVIXA TrustOS in **shadow mode** alongside an existing procurement department (one university procurement unit, hospital supply office, or hospitality group in Sri Lanka) for **6 weeks** without risking live funds.

## 6-Week Pilot Structure

| Phase | Weeks | Scope | Exit Gate |
|---|---|---|---|
| **1. Onboarding & Policy Modeling** | Week 1 | Configure department budgets in the **Internal Budget Ledger**, define owner approval thresholds, and register 5–10 recurring suppliers (`MANUAL_REVIEW` → owner-verified). | Zero unapproved spend paths; owner session & RBAC verified. |
| **2. Shadow-Mode AI Procurement** | Weeks 2–4 | Run 15–25 real procurement requests through IntentGuard, SourceX, QuoteShield, BudgetGuard, and ActionTwin in parallel with existing manual email/WhatsApp workflows. | 100% of proposals simulated read-only and paused at `AWAITING_OWNER_APPROVAL`. |
| **3. Audit & Dispute Simulation** | Week 5 | Test QuoteShield tampering detection, duplicate reservation blocking, and the policy-governed Escrow Lifecycle (`DISPUTED → REFUND_PENDING`) on Cardano Preprod testnet. | Zero budget overruns; complete append-only audit trail exported for finance review. |
| **4. Commercial Decision Gate** | Week 6 | Review time saved, prevented errors, audit-readiness score, and willingness-to-pay with the institution's finance officer. | Written pilot evaluation + Go/No-Go for paid phase. |

## Measurable Pilot KPIs
- Quotation comparison cycle time (manual baseline vs. SEYVIXA).
- Number of duplicate / out-of-budget / unverified-supplier proposals blocked automatically.
- Audit trail completeness (target: 100% of approvals bound to exact `quote_hash` and `amount_lkr`).

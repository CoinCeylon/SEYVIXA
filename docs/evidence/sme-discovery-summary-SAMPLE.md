# SIMULATED DATA – NOT REAL INTERVIEW EVIDENCE

## SEYVIXA – SME Discovery Interview Summary (Consolidated Sample Report)

> **WARNING: SIMULATED DATA – NOT REAL INTERVIEW EVIDENCE.**
>
> This consolidated report summarises **three fictional hospitality-sector sample records** created strictly as a demonstration dataset for T10.2 because `0` genuine interviews are currently recorded in [`docs/evidence/interview-log.md`](interview-log.md).
> - **Source sample records:** [`P01-sample.md`](simulated-interviews/P01-sample.md) (Small Hotel Owner), [`P02-sample.md`](simulated-interviews/P02-sample.md) (Guesthouse Owner), [`P03-sample.md`](simulated-interviews/P03-sample.md) (Hospitality Procurement Officer).
> - **Official real-evidence summary (unchanged, `0` real interviews):** [`docs/evidence/sme-discovery-summary.md`](sme-discovery-summary.md).
> - **Do not** copy simulated rows into `docs/evidence/interview-log.md`, **do not** invent participant consent or quotations, and **do not** cite these figures in the pitch deck or Blueprint §16 evidence line.

---

### 1. Interview Overview *(Simulated Dataset)*

| Sample ID | Role (D23 Anonymised) | Business Type | Source Record | Consent / Quotes |
|---|---|---|---|---|
| `P01` | Small Hotel Owner | Small Hotel | [`P01-sample.md`](simulated-interviews/P01-sample.md) | Not applicable (simulated — none) |
| `P02` | Guesthouse Owner | Guesthouse | [`P02-sample.md`](simulated-interviews/P02-sample.md) | Not applicable (simulated — none) |
| `P03` | Hospitality Procurement Officer | Small Hospitality Business | [`P03-sample.md`](simulated-interviews/P03-sample.md) | Not applicable (simulated — none) |

- **Number of simulated records:** `3` (`0` genuine interviews conducted)
- **Interview dates:** `not given` *(simulated dataset)*

---

### 2. What We Learned *(Simulated — Blueprint §15.2 Q1–Q2)*

Across `P01`–`P03`, small hospitality procurement relies on fragmented, manual channels (WhatsApp threads, phone calls, emails, notebooks, and ad-hoc spreadsheets). Owners hold informal final approval authority while staff collect supplier quotes, but spending limits are communicated verbally rather than enforced programmatically. Checking supplier reliability, delivery days, and quotation consistency before approving spend is a recurring manual bottleneck.

---

### 3. Main Problems Identified *(Simulated — Blueprint §15.2 Q3 & Q6)*

- **Manual, fragmented procurement (`P01`, `P02`, `P03`):** Supplier quotes and approvals are scattered across messaging apps, calls, and spreadsheets.
- **Duplicate & overlapping purchases (`P01`, `P02`):** Multiple staff members can place redundant orders during shift handovers or owner absences.
- **Uncontrolled spending & quote drift (`P01`, `P03`):** Price increases or mid-thread quote revisions can go unnoticed without version binding and hard budget ceilings.
- **Supplier verification gaps (`P02`, `P03`):** Urgent purchases from unverified vendors expose businesses to inflated pricing or unreliable delivery.
- **Weak audit & dispute evidence (`P01`, `P02`, `P03`):** Lack of a single tamper-evident record linking the original quote, exact approved total, and settlement proof.

---

### 4. Financial Impact *(Simulated — Blueprint §15.2 Q7)*

> **SIMULATED DATA – NOT REAL INTERVIEW EVIDENCE:** Figures below are fictional example inputs only.

| Sample ID | Role | Simulated Incident Cost (LKR) | Simulated Resolution Time |
|---|---|---:|---:|
| `P01` | Small Hotel Owner | LKR 12,500 | 3 days |
| `P02` | Guesthouse Owner | LKR 8,500 | 2 days |
| `P03` | Hospitality Procurement Officer | LKR 15,000 | 4 days |

**Verified Arithmetic (`n = 3` simulated records):**
- **Total simulated incident cost:** `12,500 + 8,500 + 15,000 = LKR 36,000`
- **Average simulated incident cost:** `36,000 / 3 = LKR 12,000`
- **Average simulated resolution time:** `(3 + 2 + 4) / 3 = 3 days`
- **Actual real-world SME incident data:** `not given` (pending real interviews).

---

### 5. Willingness to Pay *(Simulated — Blueprint §15.2 Q8)*

| Sample ID | Role | Simulated Willingness to Pay | Simulated Monthly Fee (LKR) |
|---|---|---|---:|
| `P01` | Small Hotel Owner | Yes | LKR 3,000 |
| `P02` | Guesthouse Owner | Yes | LKR 2,000 |
| `P03` | Hospitality Procurement Officer | `not given` | `not given` |

In this fictional dataset, the two owner personas (`P01`, `P02`) indicate willingness to pay (`LKR 3,000/month` and `LKR 2,000/month`), while the procurement officer (`P03`) defers pricing authority (`not given`). No real market pricing conclusions may be drawn until genuine interviews are completed.

---

### 6. Acceptance of AI-Assisted Procurement & Permission Concerns *(Simulated — Blueprint §15.2 Q4–Q6)*

- **Desired AI assistance (`P01`, `P02`, `P03`):** Supplier discovery, side-by-side quotation comparison, quote revision/tamper checks, duplicate detection, and structured purchase recommendation drafting.
- **Hard AI permission concerns (Q4):** Strict isolation from confidential business records — specifically payroll (`payroll.csv`), owner bank credentials, guest identity records, tax filings, and private corporate-rate/rebate agreements.
- **Non-negotiable human approval requirement (Q5):** AI must never independently authorise or execute financial commitments. Final owner approval bound to the exact supplier, quote revision, and total amount is mandatory.

---

### 7. Staff and Software Permissions *(Simulated — Blueprint §15.2 Q9)*

All three simulated roles expect consistent spending ceilings, role-based limits, and immutable audit trails across employees, software tools, and AI agents.

**Blueprint §16 / `AI_CONTEXT.md` Claim Boundary:** SEYVIXA's current MVP enforces permissions **only for its two AI agents** (Procurement Agent and Finance Agent). Extending identical controls to human staff and general software is planned future work (Stage 2) and is not built today.

---

### 8. What Surprised Us *(Simulated Hypotheses to Test)*

1. Participants in the sample welcome AI assistance for tedious sourcing and quote comparison when an **external deterministic policy boundary** prevents unauthorised spend.
2. **Auditability and quote-integrity tracking** (preventing silent price revisions and proving what was approved) rank alongside cost savings as primary value drivers.

---

### 9. Product Implications & Recommendations *(Unvalidated Hypotheses — Require Real Interviews)*

| # | Recommendation / Product Implication | Validation Status | SEYVIXA Alignment |
|---|---|---|---|
| 1 | Side-by-side supplier comparison (price, delivery, QuoteShield status) | Hypothesis (needs real interviews) | Screen 1 (`/workspace`), SourceX AI (`/ai/sourcex`), QuoteShield AI (`/ai/quoteshield`) |
| 2 | Mandatory human-in-the-loop owner approval bound to canonical action hash | Hypothesis (needs real interviews) | Screen 2 (`/trust`) CIP-30 wallet approval (`POST /api/approvals`) |
| 3 | Atomic budget ceilings & duplicate-spend prevention | Hypothesis (needs real interviews) | `BudgetGuard` PostgreSQL row locks (`services/budget`) |
| 4 | Hard out-of-model file/scope isolation (`payroll.csv` blocked) | Hypothesis (needs real interviews) | Policy Gateway (`apps/api/src/policy.ts`) |
| 5 | Immutable audit trail & standalone verifiable receipts | Hypothesis (needs real interviews) | `policy_events` + Ed25519 `receipt.v0` & `tools/verifier` |
| 6 | Privacy-preserving supplier eligibility verification | Hypothesis (needs real interviews) | Midnight eligibility contract (currently simulated issuer, Blueprint §13) |
| 7 | Unified RBAC for staff & software beyond AI agents | Future Stage 2 scope (not in MVP) | Planned roadmap item (Blueprint §15.4) |

---

### 10. Limitations

- **SIMULATED DATA – NOT REAL INTERVIEW EVIDENCE:** All 3 records (`P01`–`P03`) and calculations are fictional demonstration data and provide **zero** market validation.
- **No fabricated consent or quotes:** No real human consent was collected and no direct quotations are included.
- **Prototype boundaries (Blueprint §15.5 & §16):** Cardano Preprod escrow is a buyer-controlled prototype (test ADA has zero monetary value; no LKR/ADA conversion; no physical delivery verification); Midnight supplier eligibility uses a simulated issuer; only AI agents are enforced in the MVP.
- **Required next step:** Use [`docs/evidence/sme-interview-guide.md`](sme-interview-guide.md) to conduct 3–5 real interviews, log anonymised real answers in [`docs/evidence/interview-log.md`](interview-log.md), and replace `not given` entries in [`docs/evidence/sme-discovery-summary.md`](sme-discovery-summary.md).

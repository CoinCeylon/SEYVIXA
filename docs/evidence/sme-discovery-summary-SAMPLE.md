# SEYVIXA – SME Discovery Interview Summary (SAMPLE / SIMULATED EXAMPLE)

> **WARNING — SAMPLE / SIMULATED DOCUMENT ONLY — NOT REAL INTERVIEW EVIDENCE.**
>
> This file is an **illustrative formatting example** created because `0` genuine interviews are currently recorded in [`docs/evidence/interview-log.md`](interview-log.md) (as of 2026-12-09).
> - **Do not** copy these simulated rows into `docs/evidence/interview-log.md`.
> - **Do not** cite these numbers in the pitch deck, demo video, or Blueprint §16 evidence line.
> - Replace this example with real human responses in [`docs/evidence/sme-discovery-summary.md`](sme-discovery-summary.md) once genuine interviews (I1, I2, I3, T10.2) are completed.

---

### 1. Interview Overview *(Simulated Sample)*

- **Number of sample (simulated) interviews:** `3` *(0 genuine interviews)*
- **Simulated participant roles:** Hotel Owner, Guesthouse Owner, Procurement Officer
- **Simulated business types:** Small Hotel, Guesthouse, Small Hospitality Business
- **Interview dates:** `not given` *(simulated example; no real interviews conducted)*
- **Privacy compliance (Decision D23):** Role and business type only; no personal names, phone numbers, business names, or unpermitted quotes.

---

### 2. What We Learned *(Simulated Sample — Blueprint §15.2 Q1–Q2)*

The illustrative sample responses depict small hospitality businesses managing supplier procurement through WhatsApp messages, phone calls, and manual records. In smaller properties, the owner retains final purchasing authority while staff gather quotations and coordinate with suppliers. Spreadsheets or notebooks are used to track orders and invoices, without a centralised approval or procurement ledger. Participants in the sample emphasise checking supplier reliability, delivery terms, and prior transaction history before approving spend.

---

### 3. Main Problems Identified *(Simulated Sample — Blueprint §15.2 Q3 & Q6)*

The following pain points appear in the illustrative sample responses (not verified customer evidence):

- **Manual procurement processes:** Supplier quotations arrive across disconnected channels (WhatsApp, phone, paper).
- **Duplicate purchases:** Multiple staff members can accidentally place overlapping orders for the same stock.
- **Limited approval tracking:** Lack of a clear record showing who authorised a specific purchase and under what terms.
- **Supplier verification gaps:** Difficulty confirming supplier reliability and credentials consistently.
- **Fragmented financial records:** Quotations, invoices, and payment records are scattered, complicating audits and disputes.
- **Unauthorised purchasing:** Purchases can occur outside the owner's intended spending limits or approval rules.

---

### 4. Financial Impact *(Simulated Sample — Blueprint §15.2 Q7)*

> **Notice:** All figures below are **fictional sample values**, not real business records.

| Sample Participant (D23 Anonymised) | Simulated Incident Cost (LKR) | Simulated Resolution Time |
|---|---:|---:|
| Hotel Owner (Small Hotel) | LKR 12,500 | 3 days |
| Guesthouse Owner (Guesthouse) | LKR 8,500 | 2 days |
| Procurement Officer (Small Hospitality Business) | LKR 15,000 | 4 days |

**Verified Arithmetic on Sample Figures (`n = 3` simulated rows):**
- **Total simulated incident costs:** `12,500 + 8,500 + 15,000 = LKR 36,000`
- **Average simulated incident cost:** `36,000 / 3 = LKR 12,000`
- **Average simulated resolution time:** `(3 + 2 + 4) / 3 = 3 days`
- **Missing real data:** Actual incident costs and resolution times from real SMEs are `not given`.

---

### 5. Willingness to Pay *(Simulated Sample — Blueprint §15.2 Q8)*

| Sample Participant (D23 Anonymised) | Simulated Willingness to Pay | Simulated Monthly Fee (LKR) |
|---|---|---:|
| Hotel Owner (Small Hotel) | Yes | LKR 3,000 |
| Guesthouse Owner (Guesthouse) | Yes | LKR 2,000 |
| Procurement Officer (Small Hospitality Business) | `not given` | `not given` |

**Observations:** Two of the three simulated respondents indicated willingness to pay (`LKR 3,000` and `LKR 2,000` per month; one `not given`). Because these values are simulated and `n = 2` numeric entries is not a market sample, **no market pricing conclusions** may be drawn.

---

### 6. Acceptance of AI-Assisted Procurement *(Simulated Sample — Blueprint §15.2 Q4–Q6)*

In the illustrative responses, participants are open to AI assistance when strict guardrails and human approval remain mandatory:
- **Acceptable AI assistance:** Comparing supplier quotations, discovering suitable suppliers, drafting structured purchase recommendations, organising procurement records, and flagging unusual or duplicate requests.
- **Unacceptable AI autonomy:** Independently authorising or executing financial transactions, or accessing restricted confidential business records (Blueprint §15.2 Q4 — e.g. payroll or private financial files).
- **Non-negotiable control:** The business owner retains final approval authority, backed by tamper-evident audit and dispute records (Blueprint §15.2 Q6).

---

### 7. Staff and Software Permissions *(Simulated Sample — Blueprint §15.2 Q9)*

The illustrative responses favour applying consistent spending limits and approval rules across employees, software tools, and AI agents:
- Employees must stay within assigned spending limits.
- AI agents must never bypass owner approval.
- Every purchasing request and decision must be logged for owner review and audit history.

**Claim boundary (Blueprint §16 & `AI_CONTEXT.md`):** SEYVIXA's current MVP enforces permissions **only for its two AI agents** (Procurement Agent and Finance Agent). Extending identical controls to human staff and general software is planned future work (Stage 2) and is not built today.

---

### 8. What Surprised Us *(Simulated Sample)*

In the illustrative responses, two points stand out as hypotheses to test in real interviews:
1. Resistance is directed at **unauthorised financial execution**, not at AI assisting with supplier research and quotation comparison.
2. Reliable, dispute-ready **purchasing and audit records** are valued as highly as finding the lowest supplier price.

---

### 9. Changes to SEYVIXA *(Hypotheses to Validate — Not Yet Customer-Validated)*

Because all rows in this document are simulated, **every item below is an unvalidated recommendation requiring real interview confirmation**:

| # | Recommended Product Focus | Status | Alignment with SEYVIXA Architecture |
|---|---|---|---|
| 1 | Side-by-side supplier comparison (price, delivery, QuoteShield) | Needs real validation | Supported on Screen 1 (`/workspace`) & SourceX AI (`/ai/sourcex`). |
| 2 | Mandatory human-in-the-loop owner approval | Needs real validation | Enforced via CIP-30 action-hash signing on Screen 2 (`/trust`). |
| 3 | Atomic spending limits & duplicate-spend prevention | Needs real validation | Enforced server-side via PostgreSQL row locks (`BudgetGuard`). |
| 4 | Immutable audit trail & offline-verifiable receipts | Needs real validation | Gateway `policy_events` + Ed25519 `receipt.v0` & `tools/verifier`. |
| 5 | Supplier credential & eligibility verification | Needs real validation | Midnight eligibility check (currently simulated issuer, Blueprint §13). |
| 6 | Clear procurement & approval dashboard | Needs real validation | 3-screen console + AI Intelligence Overview (`/ai`). |
| 7 | Role-based spending limits for staff & software | Future work (not in MVP) | Planned Stage 2 extension; only AI agents enforced in MVP. |

Positioning note: Present SEYVIXA as a **bounded, owner-controlled AI procurement trust layer**, not an autonomous purchasing system.

---

### 10. Limitations

- **Simulated data only:** All 3 interviews, LKR figures, and opinions in this file are fictional examples and **must not** be presented as real customer feedback or market validation.
- **Zero real geographical/business coverage:** No real Sri Lankan hotel owners, guesthouse owners, accountants, or procurement staff were interviewed for this sample.
- **Prototype boundaries (Blueprint §15.5 & §16):**
  - Cardano Preprod escrow is a **buyer-controlled prototype** using test ADA (zero monetary value; no LKR/ADA conversion; does not verify physical delivery).
  - Midnight supplier eligibility uses a **simulated issuer** in the prototype.
  - Only AI agents are enforced in the current MVP.
- **Required replacement:** Conduct genuine interviews (I1, I2, I3, T10.2), log anonymised real responses in [`docs/evidence/interview-log.md`](interview-log.md), and populate [`docs/evidence/sme-discovery-summary.md`](sme-discovery-summary.md) with real evidence.

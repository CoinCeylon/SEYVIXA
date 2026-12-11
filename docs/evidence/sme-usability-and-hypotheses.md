# SEYVIXA — SME Usability-Test Kit & Adoption Hypotheses Protocol (Workstream 5)

> **Status:** `PREPARED-AWAITING-HUMAN` — **Genuine interviews logged: 0.**  
> No real users have completed these sessions yet. No satisfaction scores, timing metrics, or willingness-to-pay figures are claimed.

---

## 1. Consent & Privacy Notice (D23 Compliant)

Before starting any interview or usability session, read verbatim:

1. **Purpose:** We are evaluating a prototype procurement approval and AI safety tool for hospitality businesses. No real money or live bank accounts are used.
2. **Anonymisation (D23):** We record **only** your role and business type (e.g., *"Owner, 12-room guesthouse"*). We do **not** record your name, business name, phone number, email, address, or bank details.
3. **Separate Permissions:**
   - Permission to take anonymised notes: `Yes / No`
   - Permission to use anonymised quotations in project documentation: `Yes / No`
4. **Right to Stop:** You may skip any question or stop at any time.

---

## 2. Task-Based Usability Scenarios (for Hospitality SME Owners)

Run against the local SEYVIXA web console (`http://127.0.0.1:3000`) using clearly labelled demo data:

| Task | Prompt Given to Participant | Observable Success Criteria |
|---|---|---|
| **U1 — Request & Quote Review** | *"Check the three supplier quotes for 100 guest amenity kits and identify which supplier is recommended and why."* | Participant identifies Supplier A, distinguishes simulated LKR from test ADA, and notices ineligible/unverified flags. |
| **U2 — Security Alert Comprehension** | *"Look at the Security Notification Center. What did the AI try to do, and did any private file leave your business?"* | Participant explains in plain words that `payroll.csv` was blocked by the gateway and zero data leaked. |
| **U3 — Plain-Language Approval** | *"Review the Purchase Approval summary. State what you are approving, how much, to whom, and what happens next."* | Participant correctly answers all 4 fields without mistaking test ADA for LKR payment. |
| **U4 — ActionTwin Preview** | *"Check the ActionTwin preview before signing. Has any money moved yet?"* | Participant confirms the `SIMULATED — NOT EXECUTED` badge means nothing has executed yet. |
| **U5 — Receipt Verification** | *"Open Digital Receipts, click Verify, and explain how an accountant could double-check it."* | Participant sees `VERIFIED (6/6)` and notes the downloadable JSON / independent verifier. |

---

## 3. Measurable Adoption Hypotheses & Protocol (Zero Fabricated Metrics)

| ID | Hypothesis | Metric | Target | Current Measured Value |
|---|---|---|---|---|
| **H1** | A non-technical SME owner can understand and complete an approval review without jargon | Median time-to-approve (U3) | <= 90 seconds | *Not measured yet (0 sessions)* |
| **H2** | Plain-language summaries prevent amount/payee misunderstandings | Comprehension error rate across U1–U4 | < 5% | *Not measured yet (0 sessions)* |
| **H3** | Transparent blocked-action alerts increase owner confidence in AI assistance | Post-session trust rating (1–5 Likert) | >= 4.0 / 5.0 | *Not measured yet (0 sessions)* |
| **H4** | Owners value tamper-evident audit receipts for supplier disputes | % saying receipt helps in disputes (Q6) | >= 70% | *Not measured yet (0 sessions)* |

### Recording Genuine Results
1. Submit each genuine interview via `node scripts/submit-interview.mjs` (validates D23 anonymisation and appends to `docs/evidence/interview-log.md`).
2. Run `node scripts/analyze-interviews.mjs` to compute genuine-only summaries.
3. Run `node scripts/validate-interview-evidence.mjs` to ensure zero PII and zero false claims.

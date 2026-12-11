# SEYVIXA TrustOS — SME Discovery Interview Progress Tracker & Completion Checklist

> **Current Research Status:** **`0` genuine human interviews logged** in [`docs/evidence/interview-log.md`](interview-log.md).  
> **Honesty Rule (Blueprint §15.2, §16; D23; D84):** Synthetic sample files (`interview-log.sample.md`, `sme-discovery-summary.sample.md`, `samples/I2-sample-interview.md`) exist **solely** for format demonstration and automated validator testing. No interview task (`I1`, `I2`, `I3`, or `T10.2`) may be marked complete until genuine, consented human responses are logged and validated.

---

## 1. PR #255 Independent Review & Sample-Isolation Audit

- **PR:** `#255` (`docs/i2-sample-interview-fixture` → `development`) — **Status:** `MERGED`
- **CI Workflow (`SEYVIXA CI & Integrity Guards` / `integrity-and-tests`):** **PASS** (31s)
- **Diff Audit (`+226 / -0` lines, 3 new files):**
  - `docs/evidence/samples/I2-sample-interview.md` — clearly isolated under `docs/evidence/samples/`, starts with `SYNTHETIC SAMPLE DATA — NOT A REAL INTERVIEW. NOT VALID FOR RESEARCH EVIDENCE.`, consent explicitly marked `Not applicable — synthetic sample`, Q7/Q8/Quote set to `not given`.
  - `scripts/validate-i2-sample.mjs` & `scripts/validate-i2-sample.test.mjs` — verifies banner, Q1–Q9 ordering, `not given` markers, synthetic-only consent, D23 PII absence, and fails if synthetic fixture rows appear in `docs/evidence/interview-log.md` (`5/5` tests pass).
- **Contamination Check:** `docs/evidence/interview-log.md` and `docs/evidence/sme-discovery-summary.md` were **not modified** by PR #255 and retain `0` genuine interviews. Both `validate-interview-evidence.mjs` and `validate-i2-sample.mjs` are now enforced in `.github/workflows/ci.yml`.

---

## 2. D23, D84 & T10.2 Compliance Matrix

| Requirement | Source | Current Implementation Status |
|---|---|---|
| **Anonymisation (role + business type only; no names, phones, emails, business names)** | Decision `D23` | **Enforced in code** (`scripts/validate-interview-evidence.mjs` + `scripts/validate-i2-sample.mjs` reject email & Sri Lankan phone patterns; templates restrict fields to role & business type). |
| **Separate permission for notes & quoting; `not given` for missing answers** | Blueprint §15.2, `I2.md` | **Enforced in templates & validators** (`docs/evidence/sme-interview-guide.md`, `docs/evidence/interview-log.md`). |
| **Task ownership reassignment (`I1` & `T10.2` → Afnan; `I2` → Divejikan; `I3` → Divejikan)** | Decision `D84` (PR #250) | **Aligned** in `docs/STATUS.md` and tracked below. |
| **One-page `T10.2` summary using only real figures; omit Blueprint §16 evidence line while `n = 0`** | `docs/prompts/shahnas/T10.2.md`, Blueprint §16 | **Enforced** (`sme-discovery-summary.md` states `0` genuine interviews and keeps all findings/costs/WTP as `not given`; CI fails if `README.md`, `docs/pitch-deck-script.md`, or UI claims interviews while `n = 0`). |

---

## 3. Interview Progress Tracker (Live Ownership per D84)

| Task | Owner (D84) | Target Participant | Genuine Interviews Logged | Status | Next Human Action |
|---|---|---|---|---|---|
| **I1** | **Afnan** *(reassigned from Prabhath, D84)* | Hotel/guesthouse owner, accountant, or procurement staff | `0` | `PENDING — HUMAN INTERVIEW REQUIRED` | Conduct 1 consented interview (Q1–Q9), log anonymised row in `docs/evidence/interview-log.md` |
| **I2** | **Divejikan** *(reassigned from Abdul, D84)* | Hotel/guesthouse owner, accountant, or procurement staff | `0` | `PENDING — HUMAN INTERVIEW REQUIRED` | Conduct 1 consented interview (Q1–Q9), log anonymised row in `docs/evidence/interview-log.md` *(sample fixture in `samples/I2-sample-interview.md` does not count)* |
| **I3** | **Divejikan** | Hotel/guesthouse owner, accountant, or procurement staff | `0` | `PENDING — HUMAN INTERVIEW REQUIRED` | Conduct 1 consented interview (Q1–Q9), log anonymised row in `docs/evidence/interview-log.md` |
| **T10.2** | **Afnan** *(reassigned from Shahnas, D84)* | Consolidation of real `I1`–`I3` rows | `0` / 3 | `BLOCKED ON GENUINE I1–I3 RESPONSES` | Update `docs/evidence/sme-discovery-summary.md` using only genuine logged figures & permitted quotes |

---

## 4. Evidence Completion Checklist (Before Marking I1–I3 or T10.2 Complete)

- [ ] **Consent recorded:** Separate verbal/written permission obtained for (a) anonymised notes and (b) quoting, before pasting or logging notes.
- [ ] **D23 anonymisation verified:** Only role and business type appear in `docs/evidence/interview-log.md` (zero personal names, business names, emails, or phone numbers).
- [ ] **Honest missing-data handling:** Any skipped question, unknown incident cost, or unstated willingness-to-pay is written as `not given` (never estimated or rounded).
- [ ] **Genuine count updated:** Update `Genuine interviews logged: N` in `docs/evidence/interview-log.md` to match the exact number of filled genuine rows (`N >= 1`).
- [ ] **Automated validators pass:**
  ```bash
  node scripts/validate-interview-evidence.mjs
  node --test scripts/validate-interview-evidence.test.mjs
  node scripts/validate-i2-sample.mjs
  node --test scripts/validate-i2-sample.test.mjs
  ```
- [ ] **T10.2 summary updated:** Populate `docs/evidence/sme-discovery-summary.md` with actual observed themes, exact arithmetic on genuine numeric responses only, and what surprised the team / changed in the product.
- [ ] **Blueprint §16 pitch line check:** Only add *"We spoke to N owners. X told us their last wrong purchase cost LKR Y."* to slides/video **after** real numeric figures exist in `docs/evidence/interview-log.md`.

---

## 5. Fast Privacy-Safe Interview Submission Workflow (`scripts/submit-interview.mjs`)

After completing a **real, consented** human interview (`I1` by Afnan; `I2` or `I3` by Divejikan):

1. Save the anonymised answers in a **local git-ignored JSON file** (outside the repository or in a temp folder; never include personal names, phone numbers, emails, or business names):
   ```json
   {
     "task_id": "I2",
     "date": "2026-12-11",
     "role": "Owner",
     "business_type": "small hotel",
     "notes_permission": true,
     "quote_permission": false,
     "q1": "...", "q2": "...", "q3": "...", "q4": "...", "q5": "...",
     "q6": "...", "q7": "not given", "q8": "not given", "q9": "...",
     "incident_cost_lkr": "not given",
     "willingness_to_pay_lkr": "not given",
     "quote": "not given"
   }
   ```
2. Validate without writing (`--dry-run` is default; checks consent, Q1–Q9 completeness, D23 PII, and anti-synthetic guards):
   ```bash
   node scripts/submit-interview.mjs --input /path/to/local-interview.json
   ```
3. Write the verified anonymised row into `docs/evidence/interview-log.md` (automatically updates `Genuine interviews logged: N` and re-runs `validate-interview-evidence.mjs`):
   ```bash
   node scripts/submit-interview.mjs --input /path/to/local-interview.json --write
   ```
4. Delete the temporary local JSON file, open a PR with the updated `docs/evidence/interview-log.md`, and hand off to Afnan for `T10.2` (`docs/evidence/sme-discovery-summary.md`).

# SEYVIXA – Genuine SME Discovery Interview Guide & Recording Template (T10.2 / I1–I3)

> **Purpose:** Practical preparation kit for conducting **genuine human SME discovery interviews** (Blueprint §15.2, Decision D23, Task Cards `T10.2`, `I1`, `I2`, `I3`).
> **Official Evidence Log:** Record real, anonymised answers only in [`docs/evidence/interview-log.md`](interview-log.md). Never add simulated data from `simulated-interviews/` or `sme-discovery-summary-SAMPLE.md` to the official log.

---

## 1. Practical Interview Execution Checklist

- [ ] **Select a real participant:** Hotel owner, guesthouse owner, accountant, or hospitality procurement staff (family contacts and university networks are acceptable per Blueprint §15.2).
- [ ] **Schedule 10–15 minutes** (in person, phone, or video call).
- [ ] **Read the Introduction & Consent Script below** before asking Question 1.
- [ ] **Record TWO separate permissions:** (1) permission to take notes, and (2) separate permission to include anonymised quotations.
- [ ] **Ask all 9 official Blueprint §15.2 questions in order**, in plain words. Do **not** lead or suggest answers.
- [ ] **Do NOT explain or pitch SEYVIXA before Question 5.**
- [ ] **Write `not given`** whenever a participant gives no answer or no numeric amount — never estimate, round, or invent a figure.
- [ ] **Anonymise strictly before committing (Decision D23):** Store **role and business type only** — zero personal names, phone numbers, emails, or business names.
- [ ] **Do not paste unconsented notes or identifying details into any AI tool.**
- [ ] **Share completed anonymised notes with Shahnas** for `T10.2` and update `docs/evidence/interview-log.md` + `docs/evidence/sme-discovery-summary.md`.

---

## 2. Short Introduction & Consent Script

> **Introduction (read before Question 1 — no product pitch):**
> *"Hi, I'm a university student researching how small hospitality businesses handle supplier purchasing and spending approvals. This will take about 10 minutes. There are no right or wrong answers — I just want to understand how you handle purchasing today."*
>
> **Permission 1 — Note-Taking (required before writing answers):**
> *"Is it okay if I take written notes during our conversation? Your name, phone number, and business name will never be written down or shared — only your general role and business type, such as 'Guesthouse Owner'."*
> *(Record `Yes` or `No`. If `No`, do not take notes.)*
>
> **Permission 2 — Quotations (separate permission):**
> *"If you share a helpful comment, may I include an anonymised quote in our university project summary (with no personal or business name attached)?"*
> *(Record `Yes` or `No`. Only record a direct quote if `Yes`.)*

> **Consent and data-handling note (read or hand over before notes start):**
> Taking part is voluntary and the person may stop or skip any question at any time, and may withdraw their answers later by asking. Do not audio-record, photograph or take screen captures. Do not write names, phone numbers, emails, business names or addresses (Decision D23). Answers are used only for a university project and may appear anonymised in the public repository. Payment, discounts or promises about the product must not be offered. If the person gives no answer or no number, write `not given`. Never estimate, round or invent an answer, a number or a quote.

---

## 3. Anonymised Interview Recording Template (Decision D23)

Copy one block per genuine interview into a private local scratchpad first, verify D23 anonymisation, then transfer the summary row to [`docs/evidence/interview-log.md`](interview-log.md):

```markdown
### Genuine Interview Record — [Task ID: I1 / I2 / I3 / T10.2]

- **Date:** YYYY-MM-DD
- **Role (anonymised, D23):** <e.g., Guesthouse Owner / Small Hotel Accountant / Procurement Staff>
- **Business Type (anonymised, D23):** <e.g., Small Hotel / Guesthouse / Boutique Resort>
- **Permission to take notes:** Yes / No
- **Permission to quote (anonymised):** Yes / No

#### Responses to the Nine Official Blueprint §15.2 Questions
1. **How do you research, approve and pay suppliers today?**
   > 
2. **Who can approve spending, and how are limits enforced?**
   > 
3. **Have you had wrong, duplicate or unauthorised purchases?**
   > 
4. **What business information must an AI assistant never see?**
   > 
5. **Would you let an AI prepare a purchase if a separate system enforced permissions and your approval was still required?**
   > 
6. **What evidence would you need for an audit or a supplier dispute?**
   > 
7. **What did your last wrong, duplicate or unauthorised purchase cost (in LKR), and how long did it take to fix?**
   > (Write exact figure or `not given`)
8. **Would you pay a monthly fee to prevent that, and roughly how much?**
   > (Write `Yes`/`No`/`not given` and exact LKR amount or `not given`)
9. **Would you want the same limits and approval rules for staff, software and AI acting on your behalf? Which of them worries you most?**
   > 

#### Direct Quote (ONLY if Permission to quote = Yes; otherwise write `not permitted`)
> 
```

### Anonymised log schema (what the analysis script reads)

Each genuine interview becomes one filled row in the table of `docs/evidence/interview-log.md` and one `## Interview <id>` section below it with these fields. Only these fields are allowed; free text must pass D23.

| Field | Allowed values |
|---|---|
| `Task ID` | I1, I2, I3 or T10.2 |
| `Date` | YYYY-MM-DD |
| `**Role & Business Type:**` | role and business type only, for example `Guesthouse Owner, Small Hotel` |
| `Permission to take notes` / `Permission to quote` | `Yes` or `No` |
| `**Q1**` to `**Q9**` | the answer in the person's own meaning, or `not given` |
| `**Q7**` | exact LKR figure (`LKR 18,500`) and resolution time, or `not given` |
| `**Q8**` | `Yes`, `No` or `not given`, with an exact monthly LKR amount or `not given` |
| `Quote` | verbatim anonymised quote only if permission to quote is `Yes`, else `not permitted` |

`scripts/analyze-interviews.mjs` computes figures only from these genuine sections, refuses sample or simulated files, and reports `LOG_INCONSISTENT` if a filled table row has no section. `scripts/validate-interview-evidence.mjs` fails the build if any document or UI source claims interviews or validation while the genuine count is 0.

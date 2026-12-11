# Hospitality SME Owner UX Audit & Improvements (Workstream 6)

## Audit Findings (Non-Technical Hospitality SME Owner Perspective)

1. **Approval Jargon:** Existing approval screens expose raw cryptographic terms (`COSE_Sign1`, `canonical_payload`, `action_hash`) before answering the four questions a guesthouse owner actually asks: *What am I approving? How much? To whom? What happens next?*
2. **Opaque Security Denials:** Raw gateway codes like `RESOURCE_OUT_OF_SCOPE`, `GRANT_INTEGRITY_FAILED`, `TX_MISMATCH`, and `BUDGET_EXCEEDED` are clear to engineers, not to a hotel manager trying to know whether confidential files were safe.
3. **Multilingual Accessibility:** Hospitality SME owners across Sri Lanka operate in **English (EN)**, **Sinhala (SI)**, and **Tamil (TA)**. Approval summaries and security alerts need native EN/SI/TA plain language without hiding risk disclaimers.
4. **Honesty & Risk Visibility:** Simplification must **never** hide `Simulated LKR budget — not real money`, `Cardano testnet — test ADA has no monetary value`, or `SIMULATED — NOT EXECUTED`.

## Implemented Components

- [`PlainLanguageApprovalSummary.tsx`](../../apps/web/app/components/PlainLanguageApprovalSummary.tsx): Accessible 4-part approval summary (**What / How much / To whom / What happens next**) with EN/SI/TA toggle, keyboard support, WCAG AA contrast, and strict simulated-LKR vs. test-ADA separation (zero conversion claims).
- [`SecurityNotificationCenter.tsx`](../../apps/web/app/components/SecurityNotificationCenter.tsx): Accessible `role="region"` + `aria-live="polite"` notification center translating gateway blocks and suspicious events into safe, plain-language EN/SI/TA notices while redacting raw internal details, tokens, or stack traces.

## Usability-Test Script

See [`docs/evidence/sme-usability-and-hypotheses.md`](../evidence/sme-usability-and-hypotheses.md) Tasks **U1–U5** and Hypotheses **H1–H4**. Zero satisfaction scores are claimed until real participants complete the protocol.

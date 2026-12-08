# DV8 — Gap closure: missing gateway tests, mobile layout and the second fingerprint place

**Status: ASSIGNED by Abdul (8 Dec).** Plan first. Do this bundle after DV4 and DV5, or in the gaps while a live run waits. The `apps/api` part is tests only. If a test shows a real bug, the fix is its own commit and a reviewer other than you reads it (D42).

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` ("Known gaps and risks"), `docs/prompts/REVIEW.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at High).
- **Buddy:** Abdul reads the results and decides.
- **Target:** 9 Dec (the freeze).

## Tasks in this bundle

| ID | Task | Acceptance criteria |
|---|---|---|
| G1 | Add the two missing tests for the "grant must belong to the procurement owner" check in the gateway: one with an expired grant and one with a tampered grant (STATUS, "Gateway checks left open"). Use the existing test helpers. Do not change `execute.ts` or `policy.ts` | Each test fails if the matching check is removed. Both pass today, or the failure is reported to Abdul with the exact scenario. No production code changes in this task |
| G2 | Fix the quote table on Screen 1 at 375 px so it does not need a sideways swipe (STATUS, "Known gaps"). Display and layout only | At 375 px the quote table shows price, supplier, and the eligibility label without a horizontal scroll. Desktop layout is unchanged. Web tests and the Next.js build stay green |
| G3 | Add the second public place for the receipt-key fingerprint (Blueprint 6.8): the pitch and submission documents. Copy the fingerprint from the published `keys/` file, never retype it | The fingerprint appears in `docs/pitch-deck-script.md` and in the submission checklist section of the README with the same value as `keys/`. The note says it is the receipt-signing public key fingerprint, and that the private key is never shared |

## Read first

`docs/STATUS.md` ("Gateway checks left open" and "Second public place for the receipt-key fingerprint"), `apps/api/src/execute.ts` and its tests (how grants are checked), `apps/api/src/policy.ts`, `apps/web/app/components/` (the quote table), `keys/` (the published fingerprint), `docs/pitch-deck-script.md`, Blueprint 6.8 and 16.

## Already decided (do not redo)

- The owner comes only from the session. The grant must belong to the procurement owner (D27).
- Test networks only. No real money. Never commit a seed phrase, private key or API key.
- Label what is real. A fallback label stays as the Blueprint Section 13 says.
- No new endpoints, tables, modules, agents or screens.

## Must not do

Change `apps/api` production code in G1. Add a screen or an endpoint in G2. Edit the published key file or the fingerprint in G3. Claim that a test passed without running it.

## Tests

`pnpm --filter @seyvixa/api test` and `pnpm --filter @seyvixa/web test` stay green. `tsc` stays clean. For G1, show that each new test fails when its check is removed (remove the check locally, run the test, then restore it).

## Definition of done

Three results in one PR each or one commit each. STATUS rows for the changed items updated by the same PR. Output of `docs/prompts/REVIEW.md` pasted in the PR. Stop and report.

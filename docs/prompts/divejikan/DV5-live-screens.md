# DV5 — Replace mock fixtures with live data on Screens 1 to 3

**Status: DRAFT. Not assigned until Abdul tells you.** Plan first. No code before Abdul approves your plan. The one `apps/api` change in this bundle (task A below) is Abdul's route and needs Abdul's approval of the response shape before you code it.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at High).
- **Buddy:** Shahnas (page composition), Prabhath (Screen 2 data hooks). Abdul reviews task A.
- **Target:** 9 Dec. It can start before DV4 finishes, because it needs only the API and the seeded database, not a live chain.

## Needs first

DV3 merged (PR #100, merged), BB merged (PR #99, merged) and the seed script (merged). Prabhath's T4.3 `getBudget` helps the budget gauge; if it has not merged, the gauge stays a marked stub.

## Tasks in this bundle

| ID | Task | Acceptance criteria |
|---|---|---|
| A | Extend the response of the existing `GET /api/procurements/:id` so Screen 3 can read stored data: the procurement's actions (id, type, status, external ref), its chain settlements and its receipt id. Add fields only. No new route and no new table | Owner-scoped like today (another owner gets 404). Existing fields and tests do not change. The response schema in `packages/shared` and its test are updated |
| B | Screen 3 (`apps/web/app/settlement`): read the stored actions, settlements and receipt id from task A, and remove the mock fallback wherever live data now exists | With live data nothing on the screen is labelled mock. Where a value still has no source, the existing "mock" or "not available" label stays |
| C | Screen 2 (`apps/web/app/trust`) read-only parts: permissions, decision log, budget gauge from the existing routes (`GET /api/agents/:id/grants`, the policy events in the procurement response, `GET /api/procurements/:id`), through a small data layer | Same labelling rule as B. The approval panel is not changed |
| D | Screen 1 (`apps/web/app/workspace`): the request form already posts `POST /api/procurements`; show the stored procurement and the quotes from `GET /api/procurements/:id` and `POST /api/quotes` results. The agent feed shows real entries only if the data exists, otherwise it stays labelled mock | No invented rows. Nothing is hardcoded as if it were live |

## Read first

`apps/web/app/**` (`settlement/page.tsx`, `trust/page.tsx`, `workspace/page.tsx`, the components that mention mock), `apps/web/lib`, `apps/api/src/procurement-routes.ts` or the file that holds `GET /api/procurements/:id` (search for it), `packages/shared` procurement route schemas, `docs/evidence/DV3-screens-wiring.md` (which fixtures are mock and why). Blueprint 4.3, 7, 13 (fallback labels), 11.

## Already decided (do not redo)

- Owner identity comes from the server session only. The web app never sends an owner id.
- The browser never holds a connector or API credential. It calls only the gateway.
- Label every mock fixture and every stub. Never show an LKR to ADA conversion. LKR is a simulated budget.
- Never show a hash alone as proof that something happened.
- The wallet signs but never submits (T7.2b). Do not change the wallet helper.

## Must not do

A new endpoint, route, screen, module or table. Removing a label from something that is still mock. Calling the connectors from the browser. Adding a state library or a dependency without asking Abdul.

## Tests

- Task A: the new fields are present for the owner's procurement; another owner gets 404; a procurement without actions returns empty lists; old response consumers still pass.
- B to D: component and page tests with fixtures shaped exactly like the new API response, plus one test per screen that checks the "mock" label is gone when live data is present and stays when it is absent.
- `pnpm --filter @seyvixa/web test`, `pnpm --filter @seyvixa/api test` and `tsc` green. Run the web app against a seeded local API and check each screen by hand. Record what you saw.

## Definition of done

Tests and `tsc` green. `docs/STATUS.md` Web rows and "Known gaps" updated. `docs/evidence/DV5-live-screens.md` lists, per screen, which values are live and which are still mock. Output of `docs/prompts/REVIEW.md` pasted in the PR (task A in its own commit). Stop and report.

# DV3 — Screen 2 approval panel and Screen 3 wiring (T9.2b, T9.3)

**Status: DRAFT. Not assigned until Abdul merges this card and tells you.** Plan first. No code before Abdul approves your plan.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Owner, buddy, model

- **Owner:** Divejikan (Antigravity, Claude Sonnet 5.5 thinking, otherwise Gemini 3.8 Flash at Medium or High).
- **Buddy:** Shahnas (layouts), Prabhath (Screen 2 read-only wiring).
- **Depends on:** Shahnas's Screen 2 and 3 layouts (T9.6, T9.7, T9.8), Abdul's approvals route and execute (in `development` after PR #77), DV1 (escrow prepare routes) and DV2 (receipt verify route).
- **Target:** T9.2b 6 Dec, T9.3 9 Dec. If a layout or route is not ready, build on its mock and say so. Do not invent a route.

## Tasks in this bundle

| ID | Task | Acceptance criteria (guide) |
|---|---|---|
| T9.2b | Screen 2 approval panel: show the exact action and its hash, the owner signs with the wallet helper (`signMessage`), post `{action_id, signature, key}` to `POST /api/approvals` | The panel shows the exact stored action and hash, then submits the signed approval. A rejected approval shows the real error code |
| T9.3 | Screen 3: Midnight status, escrow A card with transaction ids and explorer links, escrow B refund evidence, receipt verify and tamper button. Escrow flow: prepare route, `signTransaction` (the wallet signs, never submits), then `POST /api/actions/execute` | Screen shows the real fallback level labels (Blueprint 13). Test ADA has no monetary value. No LKR to ADA conversion anywhere |

## Read first

`apps/web` (layout components, `lib/wallet`), `packages/shared` (typed client and schemas), `apps/api/src/app.ts` (routes), `apps/api/src/approvals.ts`, Blueprint 4.3, 6.5, 10, 13, 16. `docs/USER_FLOW.md`.

## Already decided

- The wallet signs but never submits. Only `POST /api/actions/execute` submits (Blueprint 7).
- Owner identity comes from the server session. The browser never sends an owner id, a hash to trust, or a key hash.
- The signed message is rebuilt by the server. The browser signs the text the server shows. Never ask the wallet to `signData` a transaction hash (Blueprint 6.5).
- There is no wallet registration route (option A). Registration is a one-time setup script by Abdul (BB). The UI may show the registered address and a "not registered" state, nothing more. Do not build a registration screen.
- Labels: "Simulated LKR budget — not real money", "Cardano testnet — test ADA has no monetary value", the fallback label for the real level reached, and "buyer-controlled prototype". Use the label component (T9.8). Mocked values are marked as mock.
- The only data source is the existing API (Blueprint 7). If a field is not in a route, do not add a route. Report the gap to Abdul.

## Must not do

New routes, a new screen, a wallet-only approval flow that skips the server, hard-coded results shown as real, any claim bigger than Blueprint 13 allows.

## Tests

Component tests for the approval panel states (loading, ready, signing, rejected, approved) and for the label rules. A manual UI checklist (labels visible, no conversion, no blank or broken state). Record what you could not test with a real wallet.

## Definition of done

Both screens work on the real API where it exists and on marked mocks where it does not. STATUS `apps/web` row updated. Stop and report.

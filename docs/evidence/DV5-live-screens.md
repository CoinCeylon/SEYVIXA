# DV5 — Live Data Wiring on Screens 1 to 3 (`GET /api/procurements/:id` Extension + UI Provenance)

- **Task:** DV5 (Tasks A, B, C, D) | **Blueprint:** Sections 4.3, 7, 11, 13 | **Date:** 1 December 2026 (Asia/Colombo)
- **Branch:** `feat/divejikan/DV5-live-screens` (based on `origin/development` `57fbdb1`)
- **Commit Split (per DV5 & D42):**
  1. **Commit 1 (Task A — API & shared schema, for Abdul's D42 review):** `packages/shared/src/procurement-api.ts`, `packages/shared/src/procurement-api.test.ts`, `apps/api/src/owner-scope.ts`, `apps/api/src/app.ts`, `apps/api/src/procurements.test.ts`.
  2. **Commit 2 (Tasks B–D — Web screens, render tests, `STATUS.md` & evidence):** `apps/web/**`, `docs/STATUS.md`, `docs/evidence/DV5-live-screens.md`.

---

## 1. Per-Screen Data Provenance (Live vs Mock / Unavailable)

| Screen | Live Stored Gateway Data Used | Still Mock or Explicitly Marked Unavailable |
|---|---|---|
| **Screen 1 — Workspace (`/workspace`)** | `POST /api/auth/login` (`OwnerSession` bar in `layout.tsx`), `POST /api/procurements`, and `GET /api/procurements/:id` supply stored procurement `description` and `status`, `quotes`, and `decision_log` events. Agent names are mapped from `permissions` (no fallback to hardcoded agent names when live). Empty `quotes` and `decision_log` stay empty (no invented rows). | When the gateway is unreachable or unauthenticated, falls back to explicitly labelled `Mock fixture` data. |
| **Screen 2 — Trust & Approval Centre (`/trust`)** | `GET /api/procurements/:id` supplies `permissions` (read-only grant rows; simulated revoke/re-activate buttons removed), `decision_log`, and `budget` (renders live `BudgetSummary` when `getBudget` is wired, or explicit `Budget not available (gateway stub)` when stubbed). Expiry timestamps display explicitly in UTC. `ApprovalPanel` (T9.2b) is unchanged. | Offline fallback retains explicit `Mock fixture` badge. `GET /api/agents/:id/grants` does not exist in Blueprint §7; no route was added and `permissions` from `GET /api/procurements/:id` is used instead. |
| **Screen 3 — Settlement & Proof Centre (`/settlement`)** | `GET /api/procurements/:id` Task A extension supplies `actions` (`{ id, action_type, status, external_ref }`), `settlements` (Cardano Preprod `chain_transactions` linked via owned actions, with validated 64-hex Preprod CardanoScan explorer links), and `receipt_id` (latest `verification`-view receipt or `null`). `StoredSettlementSummary` displays honest status (`Stored gateway data. Chain records have not been independently verified by this screen.`). `ReceiptCard` in live mode (`isMockData={false}`) shows `Not checked` until the owner triggers `GET /api/receipts/:id/verify` and strips mock business/LKR data. | Midnight eligibility is not present in the stored procurement response and displays `"Midnight eligibility not available from the stored procurement response. Issuer is simulated."` Locked amount and script address are explicitly marked unavailable in the summary. When the gateway is unreachable, Screen 3 falls back to explicitly labelled `Mock settlement preview` / `MOCK SETTLEMENT FIXTURE` / `MOCK RECEIPT PREVIEW`. |

---

## 2. Task A API Response Extension (`GET /api/procurements/:id`)

- **Additive fields only (zero new routes, zero new tables):**
  - `actions`: `Array<{ id, action_type, status, external_ref }>` (defaults to `[]` for older consumers). Never returns `canonical_payload`, `commitment_salt`, `ticket_nonce`, or `ticket_expires_at`.
  - `settlements`: `Array<ChainTransaction>` joined strictly on `a.external_ref = c.tx_hash AND c.chain = 'cardano' AND c.network = 'preprod' AND c.kind = a.action_type` (defaults to `[]`).
  - `receipt_id`: latest `verification`-view receipt UUID for the procurement or `null` (defaults to `null`). Never returns `full`-view receipt payloads.
- **Owner scoping (D27):** Every query in `settlementSummary` (`apps/api/src/owner-scope.ts`) independently joins `procurements p` and filters `p.owner_id = $1 AND p.id = $2` (and `a.owner_id = $1` on actions/settlements). Another owner receives `404`.
- **Shared contract note (for Abdul):** `packages/shared/src/procurement-api.ts` was extended additively; Abdul records the `docs/DECISIONS.md` entry upon reviewing Commit 1 (per D42).

---

## 3. Automated Verification (Node v26.13.1, pnpm 12.23.0)

| Check | Command | Observed Result |
|---|---|---|
| Shared schemas & Task A strictness | `pnpm --filter @seyvixa/shared test` | **64 / 64 pass** (`exit 0`) |
| Web unit, page-flow & real-TSX render tests | `pnpm --filter @seyvixa/web test` | **98 / 98 pass** (`exit 0`, including `apps/web/app/components/dv5-render.test.ts` verifying live vs mock labels and empty states across all 3 screens) |
| Non-DB API unit tests | `node --test src/config.test.ts src/escrow-prepare.test.ts src/receipts.test.ts` | **All pass** (`exit 0`) |
| Workspace TypeScript checks | `pnpm -r --if-present typecheck` | **All 7 workspace packages pass** (`exit 0`) |
| Next.js 16.4.6 production webpack build | `pnpm --filter @seyvixa/web build` | **Succeeded** (`exit 0`; `/`, `/workspace`, `/trust`, `/settlement` prerendered cleanly) |

---

## 4. What Was Not Run in This Session (Honest Reporting)

1. **PostgreSQL-backed `pnpm --filter @seyvixa/api test` (including `src/procurements.test.ts` Task A DB test):** Docker Desktop daemon was not running on this host during the 1 Dec verification pass (`localhost:5432` closed). The Task A DB integration test (`apps/api/src/procurements.test.ts`) was typechecked cleanly (`tsc --noEmit` exit 0) and should be executed against PostgreSQL once Docker Desktop is started.
2. **Manual Chrome browser click-through against the running seeded local gateway + `apps/web`:** Not run while PostgreSQL / gateway container is stopped; real-TSX SSR rendering of all 3 screens (live, empty, and mock fallback states) is covered by `apps/web/app/components/dv5-render.test.ts`.

---

## 5. Addendum — Live PostgreSQL API & Authenticated Chrome Verification (2026-12-09)

Re-verified on `origin/development` (`3a1be63`) against running Docker PostgreSQL (`seyvixa-db-1`), Connectors (`:4100`), Gateway API (`:4000`), and Next.js Web Console (`:3000`):

### 5.1 Full PostgreSQL API & Workspace Test Results
| Check | Command | Observed Result |
|---|---|---|
| Full PostgreSQL API suite (clean migrated DB `0001`–`0007`, incl. `src/procurements.test.ts` Task A DB tests) | `pnpm --filter @seyvixa/api test` | **402 / 402 pass** (`372/372` unit/integration + `30/30` P0 & committed tests, `0` failed) |
| Shared schemas (incl. Task A response schema) | `pnpm --filter @seyvixa/shared test` | **64 / 64 pass** (`0` failed) |
| Web unit, page-flow & SSR render tests | `pnpm --filter @seyvixa/web test` | **145 / 145 pass** (`0` failed) |
| Workspace TypeScript checks & Next.js build | `pnpm -r --if-present typecheck` & `pnpm --filter @seyvixa/web build` | **7 / 7 packages pass**, **30 / 30 routes compiled** |

### 5.2 Authenticated Live Chrome Verification (Screens 1–3)
Authenticated via real `POST /api/auth/login` (`HTTP 200`, HttpOnly `sva_session` cookie) against the live seeded local gateway and verified at both Desktop (`1440×900`) and Mobile (`375×812`) viewports:

| Screen | Live Gateway Badge | Mock Labels Shown? | Desktop (`1440px`) Overflow | Mobile (`375px`) Overflow | Observed Live Data |
|---|---|---|---|---|---|
| **Screen 1 (`/workspace`)** | `Live gateway` | None (`false`) | `false` | `false` (`375 / 375px`) | Stored procurement `"Buy 100 guest kits for the hotel. Deliver by 2026-12-05."`, `LKR 120,000.00`, `3` quotes, `2` agent grants (`Finance Agent`, `Procurement Agent`). |
| **Screen 2 (`/trust`)** | `Live gateway` | None (`false`) | `false` | `false` (`375 / 375px`) | Live quote selector (`Supplier A — LKR 70,000.00`), `LIVE QUOTE READY FOR GATEWAY EVALUATION`, zero expired mock action fixtures. |
| **Screen 3 (`/settlement`)** | `Live gateway` | None (`false`) | `false` | `false` (`375 / 375px`) | `Stored gateway data. Chain records have not been independently verified by this screen.`, `No stored actions available.`, `No stored chain settlements available.`, `Buyer Address: Wallet not registered yet`. |

### 5.3 Remaining Human Actions for DV5
1. **Interactive Lace CIP-30 browser extension signing:** Headless Chrome cannot interact with the user's Lace wallet extension popup; requires manual click-through in a Lace-equipped Chrome profile once the owner wallet is registered.
2. **Abdul's D42 review of Task A:** Independent D42 sign-off on the additive `GET /api/procurements/:id` fields and corresponding `docs/DECISIONS.md` entry.

---

## Automated checks (not a manual human sign-off)

- **Date / Commit:** 2026-12-11 (`7b263b7`, Next.js production server on `127.0.0.1:3000`)
- **Live HTTP route checks:**
  - `GET http://127.0.0.1:3000/workspace` → `HTTP 200` (`29,534` bytes, persistent `Simulated LKR budget` and `test ADA has no monetary value` disclaimers present)
  - `GET http://127.0.0.1:3000/trust` → `HTTP 200` (`29,663` bytes, both persistent disclaimers present)
  - `GET http://127.0.0.1:3000/settlement` → `HTTP 200` (`29,227` bytes, both persistent disclaimers present)
- **Automated TSX & unit suite:** `pnpm --filter @seyvixa/web test` → **157/157 pass** (including `dv5-render.test.ts` Screen 1–3 SSR assertions, `BudgetGauge` unavailable-state check, `SEC-01`, `SEC-02`, and `UI-01`).

## Manual Browser Sign-Off Checklist (Chrome + Lace, Pending Human Tester)

> **Important:** Automated render/Playwright checks do **not** replace this manual human sign-off. Complete on desktop (`>= 1280px`) and mobile (`375px` DevTools emulation) against live Gateway API (`:4000`) + Next.js production build (`:3000`) + Lace on Cardano Preprod (Network ID `0`).

| # | Screen & Viewport | Manual Step | Expected Result | Pass / Fail |
|---|---|---|---|---|
| 1 | `/login` & `/workspace` (Desktop + 375px) | Sign in as demo owner; load seeded or new procurement | Green **Live gateway** badge; persistent simulated-LKR & testnet-ADA banners; zero sideways overflow at 375px | `[ ]` |
| 2 | `/workspace` (Desktop + 375px) | Inspect quotes table and Gateway decision log | Stored quotes shown as escaped plain text; `DENY: RESOURCE_OUT_OF_SCOPE` links to `/trust` | `[ ]` |
| 3 | `/trust` (Desktop + 375px) | Inspect real `BudgetGauge`, agent grants, ActionTwin preview, and QuoteShield card | Real PostgreSQL `getBudget` totals (no stub); ActionTwin shows `SIMULATED — NOT EXECUTED`; QuoteShield badges come from API | `[ ]` |
| 4 | `/trust` (Desktop + Lace) | Click **Evaluate ESCROW_LOCK from Quote** → **Connect CIP-30 Wallet** → **Sign & Submit Approval** | Live `action_hash` + `approval_nonce` signed in Lace; gateway returns `APPROVED` + single-use `svt_` ticket | `[ ]` |
| 5 | `/settlement` / `/blockchain/cardano` (Desktop + 375px + Lace) | Inspect escrow lifecycle, CardanoScan links, signed receipt download, and Midnight privacy card | Real Preprod tx links readable in light & dark mode; receipt downloads cleanly; Midnight shows actual level (**Level 2 — Simulated** unless Level 1 is verified) | `[ ]` |

- **Human Tester:** `________________`
- **Date (UTC):** `________________`
- **Tested Commit:** `________________`
- **Overall Sign-Off (`PASS` / `FAIL`):** `________________`

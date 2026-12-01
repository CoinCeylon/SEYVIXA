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

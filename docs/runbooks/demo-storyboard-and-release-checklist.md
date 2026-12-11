# SEYVIXA TrustOS — Live Demo Storyboard, Pre-Flight & Release Checklist

- **Owners:** Afnan (demo & pitch), Abdul (final tag & submission per D73), Whole Team
- **Status:** `PREPARED-AWAITING-HUMAN`

---

## 1. Pre-Flight Checklist (15 Minutes Before Recording)

1. Start PostgreSQL (`docker compose up -d db`). **Do NOT run `pnpm seed`** on a database that already has the registered owner wallet.
2. Verify receipt fingerprint consistency: `node scripts/verify-receipt-fingerprint.mjs`
3. Start services:
   - Connectors (`:4100`): `CONNECTOR_HOST=127.0.0.1 CONNECTOR_PORT=4100 pnpm --filter @seyvixa/connectors start`
   - Gateway API (`:4000`): `CONNECTOR_URL=http://127.0.0.1:4100 SESSION_COOKIE_SECURE=false pnpm --filter @seyvixa/api start`
   - Web Console (`:3000`, production build): `pnpm --filter @seyvixa/web build && pnpm --filter @seyvixa/web exec next start -H 127.0.0.1 -p 3000`
4. Confirm Chrome has Lace set to **Cardano Preprod (Network ID `0`)** with at least `15 tADA`.
5. Confirm `http://127.0.0.1:3000/workspace` shows the green **Live gateway** badge after owner sign-in.

---

## 2. Live Demo Storyboard (3–4 Minutes)

| Scene | Screen / Tool | Exact Action | What Judges See (Verified Facts Only) | Fallback if External API Slow |
|---|---|---|---|---|
| **1. Request & AI Controls** | `/workspace` | Open seeded or new procurement (`LKR 120,000.00` simulated budget) | Persistent banners (*Simulated LKR budget — not real money*, *Cardano testnet — test ADA has no monetary value*), quotes table, and Gateway decision log (incl. `DENY: RESOURCE_OUT_OF_SCOPE` on `payroll.csv`) | Show stored gateway data; if offline, label clearly as `Mock fixture` |
| **2. QuoteShield & ActionTwin** | `/trust` | Show QuoteShield evidence + run ActionTwin read-only preview + real `BudgetGauge` | `SIMULATED — NOT EXECUTED` dry-run 8-check table, real PostgreSQL `BudgetGauge` totals, and agent grants | ActionTwin runs purely against local PostgreSQL; zero external dependency |
| **3. Owner CIP-30 Approval** | `/trust` | Click **Evaluate ESCROW_LOCK from Quote** → **Connect CIP-30 Wallet** → **Sign & Submit Approval** in Lace | Server-built `action_hash` + `approval_nonce`, Lace `signData` (`COSE_Sign1`), gateway returns `APPROVED` + single-use `svt_` ticket | Re-evaluate if 30-min approval TTL expires |
| **4. Cardano Preprod Lock & Release** | `/settlement` or `/blockchain/cardano` | Click **1. Prepare, Sign & Execute Lock** → confirm on CardanoScan → **Evaluate Release Action** → **Sign & Release** in Lace | Live Preprod tx hashes (or reference verified DV4 Run A lock `39ca871d...48a` & release `fe1d7ee8...14c` on Preprod CardanoScan) | If Preprod block confirmation lags during recording, show the already-confirmed DV4 Run A transactions on Preprod CardanoScan and state they are from the recorded DV4 run |
| **5. Six-Check Verifier & Tamper Demo (P0-7)** | Terminal | Run `node --env-file=.env tools/verifier/src/cli.ts --receipt <private-receipt.json> --trusted-fingerprint 3a21702b80f00a29165a1f101ad56446372c35299a9179dcfaea9ced70a75bba`, then run `tools/verifier/tamper/` | Unaltered receipt prints **`VERIFIED` (6/6 `[PASS]`)**; tampered 1-field receipt prints **`REJECTED`** | Offline checks 1–2 still verify even without internet; online checks 3–5 require Blockfrost |
| **6. Midnight Privacy Panel** | `/settlement` | Scroll to Midnight Supplier Eligibility card | Public vs. private disclosure boundary. **Show the actual level derived from the API:** **Level 1 — Midnight Preview verified (simulated issuer)** when `MIDNIGHT_ELIGIBILITY_CONTRACT_ADDRESS` & `MIDNIGHT_INDEXER_URL` are set and verified (Afnan's verified fresh HTTP pass: `fe55976b...4e57`, block `488478`), or **Level 2 — Simulated** when unconfigured/failed. | Never hardcode Level 1; always show the real API-derived badge |

---

## 3. Final Release Checklist (Owner: Abdul per D73)

- [ ] All automated tests green (`@seyvixa/api`, `@seyvixa/chain`, `@seyvixa/web`, `@seyvixa/verifier`, `@seyvixa/shared`, `@seyvixa/budget`, `@seyvixa/agents`, `@seyvixa/connectors`, all 7 typechecks, Next.js build).
- [ ] `node scripts/verify-receipt-fingerprint.mjs` and `node scripts/check-dockerignore.mjs` pass.
- [ ] Docker build secret audit completed on a host with Docker Hub DNS (`docs/evidence/docker-secret-audit.md`).
- [ ] Non-author D42 reviews signed in `docs/runbooks/d42-review-packets.md` (AR1 by Afnan; UI/QuoteShield/DV5-A by Abdul/teammate).
- [ ] DV5 manual Chrome + Lace browser sign-off completed in `docs/evidence/DV5-live-screens.md`.
- [ ] Genuine SME interviews (`I1`–`I3`) logged in `docs/evidence/interview-log.md` and summarised in `docs/evidence/sme-discovery-summary.md` (`node scripts/validate-sme-interviews.mjs` passes).
- [ ] Receipt public key fingerprint published externally (`docs/runbooks/external-fingerprint-publication.md`).
- [ ] Branch protection enabled on `main` and `development` (`docs/runbooks/branch-protection-and-infra.md`).
- [ ] D40 key-custody channel filled in by Abdul in `docs/DECISIONS.md`.
- [ ] Demo video recorded and uploaded; final release tag created by Abdul.

# SEYVIXA — Operational Runbooks, Alert Rules & OWASP ASVS Checklist (Workstream 9)

**Last Updated:** 2026-12-11 (`feat/post-mvp-hardening`)

---

## 1. Observability & Alert Rules

- **Endpoints:** `GET /healthz` (liveness), `GET /readyz` (PostgreSQL readiness, returns `503` on DB outage), `GET /metrics` (Prometheus text format).
- **Redaction:** `apps/api/src/observability.ts` (`redactSensitiveFields`) + Fastify `LOG_REDACT_PATHS` strip `sva_` tokens, `svt_` tickets, `authorization`, `cookie`, `commitment_salt`, `signed_tx`, and private keys from logs.

| Alert | Signal | Threshold | Severity | Action |
|---|---|---|---|---|
| **API Readiness Down** | `GET /readyz != 200` | 2 consecutive probes (30s) | Critical | Page on-call; check PostgreSQL container & connection pool. |
| **Elevated 5xx Rate** | `seyvixa_http_responses_5xx_total / seyvixa_http_requests_total` | > 1% over 5 min | High | Inspect structured logs; verify DB & Blockfrost reachability. |
| **Gateway Denial Spike** | `policy_events` `decision='DENY'` | > 20/min per owner | High | Possible prompt-injection or compromised agent; suspend agent via `/api/agents/:id/suspend`. |
| **FX Rate Stale/Unavailable** | `RateProvider` returns `UNAVAILABLE` | > 15 min staleness | Medium | Spend authorization fails closed; verify `FX_API_KEY` and upstream FX API status. |
| **Unreconciled Chain Txs** | `actions.status IN ('EXECUTING','UNKNOWN')` > 10 min | >= 1 row | High | Run startup/periodic reconciliation (`reconcileOpenActions`); never build a second tx. |

---

## 2. Incident Response, Key Rotation & Outage Runbooks

### 2.1 Incident Response (Compromised Agent or Prompt Injection)
1. Immediately suspend or revoke the agent via `POST /api/agents/:id/revoke` (takes effect on the next request; revokes active grants).
2. Query append-only `policy_events` and `actions` for the procurement to confirm zero unauthorized `SUCCEEDED` actions.
3. Export affected `receipt.v0` JSON files and verify offline with `tools/verifier/src/cli.ts --json`.

### 2.2 Key Rotation
- **Receipt Signing Key (`RECEIPT_SIGNING_PRIVATE_KEY`):** Generate a new Ed25519 keypair outside Git via `tools/keygen`, publish the new fingerprint in two independent channels (D41), keep old public key archived for historical receipt verification, and inject the new private key via secret manager (D40).
- **Grant HMAC Key (`GRANT_HMAC_KEY`):** Rotate during maintenance window and re-sign active grants; tampered/old tags fail closed with `GRANT_INTEGRITY_FAILED`.
- **Midnight Issuer Key (`MIDNIGHT_ISSUER_PRIVATE_KEY`):** Rotate in KMS/env and publish new issuer fingerprint; revoke compromised credentials via `revokeCredential()`.

### 2.3 Chain / Provider Outage
- **Blockfrost Preprod Outage:** `getTxStatus` returns `error/api_unreachable`; `reconcileChainTx` keeps actions `UNKNOWN` (never marks `FAILED` during outage). Wait for Blockfrost recovery, then re-run reconciliation.
- **Midnight Preview Outage:** `createMidnightPreviewVerifier` fails closed (`valid: false`); UI stays at **Level 2 — Simulated**.
- **FX Provider Outage:** `authorizeSpendWithRate` fails closed (`UNAVAILABLE`) and blocks new spend rather than using a fabricated rate.

---

## 3. Tested Recovery Drill & Local Load Benchmark (Real Measured Results — 2026-12-11)

- **PostgreSQL Backup & Restore Drill (`node scripts/db-backup-restore-drill.mjs`):**
  - Container: `seyvixa-db-1`, source DB: `seyvixa_hardening_test` (11 migrations, **32 public tables**)
  - Dump size: `402,200 bytes` (`291 ms`), Restore into disposable DB: `815 ms`, Total: `1,692 ms`
  - Result: **PASS** (exact 32/32 table parity verified, disposable DB dropped cleanly).
- **Local HTTP Load Benchmark (`node apps/api/scripts/load-benchmark.mjs`, 1,000 requests/route @ concurrency 20, single-node Windows + Docker PostgreSQL against real `buildApp`, 2026-12-12T00:19Z):**
  - `GET /healthz` *(success path, `200: 1000`)*: **3,792.5 RPS**, `p50: 4.27 ms`, `p95: 9.90 ms`, `p99: 25.37 ms`
  - `GET /readyz` *(success path, real DB `SELECT 1`, `200: 1000`)*: **2,759.4 RPS**, `p50: 6.51 ms`, `p95: 11.73 ms`, `p99: 23.67 ms`
  - `GET /api/procurements/:id` *(success path, seeded valid procurement, `200: 1000`)*: **352.8 RPS**, `p50: 58.70 ms`, `p95: 75.07 ms`, `p99: 92.24 ms`
  - `GET /api/receipts/:id/verify` *(success path, seeded receipt + local verifier, `200: 1000`)*: **767.0 RPS**, `p50: 25.58 ms`, `p95: 34.58 ms`, `p99: 38.36 ms`
  - `POST /api/approvals` *(rejection path only — unknown `action_id`, `404: 1000`)*: **562.5 RPS**, `p50: 35.54 ms`, `p95: 43.27 ms`, `p99: 54.82 ms` — *early-exit rejection path; **approval success path: not measured***
  - `POST /api/escrows` *(rejection path only — `escrowPrepare` unconfigured, `503: 1000` fail-closed)*: **1,011.1 RPS**, `p50: 18.95 ms`, `p95: 27.25 ms`, `p99: 31.74 ms` — *early-exit unconfigured rejection path; **escrow success path: not measured***
  - *History:* an earlier benchmark (commit `1e9f5d3`, 2026-12-11) recorded `500: 1000` for this route because `app.ts` then answered a generic 500 when `escrowPrepare` was unset. Commit `3f71798` changed the code to `503 ESCROW_PREPARE_UNAVAILABLE` (test: `escrow-prepare.test.ts`, "returns 503 ... not generic 500") and the benchmark above is the post-fix run. Both numbers were true for their commit; only 503 is true on `main` now. The harness label (`apps/api/scripts/load-benchmark.mjs`) already says 503.
  - **Success paths for approvals and escrow (`node apps/api/scripts/load-success-paths.mjs`, 2026-12-12, three runs of 1,000 requests per route, concurrency 20):** seeded valid fixtures, every response `200` (3 x 1,000 of 3 x 1,000 for each route; 1,000 distinct `ESCROW_LOCK` actions moved `PENDING_APPROVAL` -> `APPROVED` per run). Hardware: Intel Core i7-12700H (20 logical CPUs), 23.7 GB RAM, Windows 11 (10.0.26300), Node 24.10.0, `postgres:16-alpine` in Docker on the same host, client and server on one machine.
    - `POST /api/approvals` *(success path: genuine CIP-30 `COSE_Sign1` signature from a registered throwaway wallet, distinct pending action per request, DB commit)*: **255-269 RPS**, `p50` 72.9-76.4 ms, `p95` 98.7-101.4 ms, `p99` 116.8-168.8 ms (runs: 269.4/72.89/99.73/116.82, 254.9/76.39/101.38/168.8, 263.2/74.51/98.66/147.28 as RPS/p50/p95/p99).
    - `POST /api/escrows` *(success path: unsigned lock transaction built by the real `MeshTxBuilder`; the buyer UTxO lookup is an in-process stub, so there is **no chain or network I/O** in this number; same stored action each request, which the route does not mutate)*: **136-147 RPS**, `p50` 134.9-143.4 ms, `p95` 176.9-203.5 ms, `p99` 193.6-227.4 ms (runs: 146.7/134.88/176.93/193.57, 136.1/142.48/203.5/227.39, 138.5/143.37/189.69/201.69).
    - Still **not measured**: `POST /api/escrows/:id/release` and `/refund` success paths (need a confirmed lock UTxO and a Plutus evaluation per request); any live Cardano or Midnight call; browser wallet signing time; multi-node or production capacity. Seeding time is excluded from the measured window.
  - *Note: Local single-node measurements only — not production multi-region capacity claims.*

---

## 4. OWASP ASVS-Style Security Checklist (Honest Status)

| ASVS Area | Control | Status | Evidence / Gap |
|---|---|---|---|
| **V2 Authentication** | Hashed agent bearer tokens (`sva_`), HttpOnly owner session, login rate limiting | `PARTIAL` | Tested in `agent-auth.test.ts` & `session.test.ts`. **Gap:** single-tenant demo login; production needs OIDC/MFA. |
| **V4 Access Control** | Owner-scoped queries, HMAC-tagged grants, TOCTOU revalidation, zero agent escrow scopes | `DONE-VERIFIED` | `p0-p1.test.ts`, `agent-registry.test.ts`, multi-agent HTTP E2E tests. |
| **V5 Validation & Sanitization** | Strict Zod schemas, RFC 8785 canonicalizer fuzz tests, 256 KiB connector cap | `DONE-VERIFIED` | `packages/shared`, `ws7-expanded-security.test.ts`. |
| **V6 Cryptography** | Ed25519 receipts, CIP-30 `COSE_Sign1`, QuoteShield Ed25519, Midnight issuer Ed25519, D85 fee cap | `DONE-VERIFIED` | `tools/verifier` (24/24), `midnight-issuer.test.ts`, `chain-actions.test.ts`. |
| **V7 Error Handling & Logging** | Generic HTTP errors, secret/PII redaction, zero stack traces in responses | `DONE-VERIFIED` | `observability.test.ts`, `app.ts` error handler. |
| **V10 Malicious Code / Supply Chain** | Pinned Node/pnpm lockfile, CI secret scan (`scripts/secret-scan.mjs`), `.dockerignore` check | `PARTIAL` | CI gates active. **Gap:** signed container images & automated SBOM publishing pending CI host setup. |
| **V14 Configuration** | Env-only secrets, fail-closed missing config | `PARTIAL` | Enforced in `main.ts` & adapters. **Gap:** D40 production secret-manager channel & GitHub branch protection pending Abdul. |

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
- **Local HTTP Load Benchmark (`node apps/api/scripts/load-benchmark.mjs`, 120 requests @ concurrency 15, single-node Windows + Docker PostgreSQL against real `buildApp`):**
  - `GET /healthz`: **1,861.4 RPS**, `p50: 5.44 ms`, `p95: 20.07 ms`, `p99: 22.26 ms`, `0 unexpected`
  - `GET /readyz` (real DB `SELECT 1`): **1,347.1 RPS**, `p50: 8.40 ms`, `p95: 32.44 ms`, `p99: 34.88 ms`, `0 unexpected`
  - `POST /api/approvals` (owner auth + validation/DB path): **980.1 RPS**, `p50: 14.72 ms`, `p95: 19.88 ms`, `p99: 21.87 ms`, `0 unexpected`
  - `POST /api/escrows` (owner auth + prepare/DB path): **1,425.1 RPS**, `p50: 10.28 ms`, `p95: 14.17 ms`, `p99: 15.27 ms`, `0 unexpected`
  - `GET /api/receipts/:id/verify` (owner auth + DB lookup path): **1,434.5 RPS**, `p50: 9.74 ms`, `p95: 16.06 ms`, `p99: 16.72 ms`, `0 unexpected`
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

# SEYVIXA Innovation Specs (specification only, nothing here is built)

Status of every section: `SPEC-ONLY`. Written 2026-12-12 against `main` at `609094c`.
Rules that bind all five: the gateway decides and executes, LLM output never authorizes anything, risk scores inform and never replace policy, supplier content is data, test networks only, no feature may claim more than is implemented (`CLAUDE.md`). New endpoints and screens need a Blueprint change (Section 7 is the complete allowed set), so each design says where it would attach.

## 1. Supplier Trust Passport

**Problem.** A buyer must trust a supplier's eligibility, but the supplier does not want to hand over documents to every buyer.
**Exists today.** Midnight eligibility contract and challenge flow (`apps/api/src/supplier-verify.ts`, `contracts/midnight/eligibility`), simulated issuer (Ed25519, `midnight-issuer.ts`), `midnight_verifications` table (migration 0006), `supplier_verifications` tables (0007), PR #285 verifier (open). UI shows Level 2 Simulated.
**Design.** A passport is a signed, expiring bundle of *claims about a supplier* (eligible: yes/no, claim schema version, issuer id, key fingerprint, expiry, revocation pointer). Verification reuses the #285 standalone verifier outcomes. Selective disclosure: the buyer requests named claims; only commitments plus the signed result are shared, never source documents. Binding: `subject_id` is the supplier UUID, plus a challenge nonce per buyer request (replay protection).
**Threat model.** Issuer key compromise; stale or revoked claims; claim substitution between suppliers; replay of an old passport; a supplier presenting someone else's passport; over-disclosure via claim names.
**Depends on.** #285 and #289 merged; compiled-contract decoder on the live path; real issuer custody (KMS/HSM option analysis in the roadmap).
**Risks.** Wording: it must never be called "verified supplier" while the issuer is simulated. Privacy claims need review of what the claim set leaks.
**Acceptance.** A passport verifies offline with only a pinned registry fingerprint; each of the six verifier outcomes is reachable from a fixture; an expired, revoked, wrong-supplier, replayed or tampered passport is rejected; UI line reads `Issuer: simulated` until a real issuer is evidenced.
**Tests.** Reuse the eight #285 cases; add claim-subset disclosure, cross-supplier substitution, and nonce reuse across two buyers.

## 2. Agent Behaviour Monitoring

**Problem.** Policy checks each action in isolation; a slow, patterned abuse (probing resources, repeated denials, odd hours) is invisible.
**Exists today.** `policy_events` (every ALLOW/DENY/APPROVAL_REQUIRED with reason codes), `agent_execution_logs`, `agent_registry_audit`, observability counters (`/metrics`), TrustArena harness.
**Design.** A read-only detector over `policy_events` produces *explainable events* (rule id, window, counts, linked event ids) into a separate append-only table. Detection is **separate from authorization**: an event can notify the owner or suggest suspending an agent, but suspension is an owner action through the existing agent-registry endpoint; no detector output feeds `checkPolicy`. Tamper evidence: each monitoring event stores the hash of the previous event (hash chain) and the receipt-signing key signs a periodic digest.
**Threat model.** Attacker who triggers false positives to get an agent suspended (DoS on the business); attacker who stays under thresholds; tampering with the monitoring table; detector reading attacker-controlled text.
**Depends on.** none for rules over structured fields; optional LLM explanation text must be display-only.
**Risks.** False positives. Acceptance requires a *measured* rate on labelled fixtures, not an assumed one.
**Acceptance.** Each rule has a fixture that triggers it and a benign fixture that must not; reported false-positive and false-negative counts on the fixture set; deleting or editing a stored event breaks the chain check; removing the detector changes no authorization result (test: run the policy suite with the detector disabled and enabled, same decisions).
**Tests.** Rule fixtures, hash-chain tamper test, "detector cannot influence policy" differential test.

## 3. Universal Verifiable Action Receipts

**Problem.** `receipt.v0` covers escrow outcomes; approvals, policy decisions, budget reservations and tool executions leave no signed, portable record.
**Exists today.** `receipt.v0` (Ed25519, `docs/receipt-spec-v0.md`), published key fingerprint check (`scripts/verify-receipt-fingerprint.mjs`), standalone verifier `tools/verifier` (Checks 1 to 6, offline), `policy_events`, `budget_ledger_entries`.
**Design.** A `receipt.v1` envelope per action: `action_hash`, policy decision id, approval reference, budget reservation id, executor result, timestamps, `prev_receipt_hash` for ordering, Ed25519 signature by the receipt key. No confidential data on-chain: only an optional commitment hash may be anchored. The verifier gets a v1 mode that checks the signature, the hash chain and the linked facts it can check offline; anything it cannot check offline is reported `UNVERIFIABLE`, never `VERIFIED`.
**Threat model.** Receipt forgery (key theft), omission of events from the chain, replay of an old receipt for a new action, a receipt that proves only a hash.
**Depends on.** key custody decision; schema versioning that keeps `receipt.v0` verifiable.
**Risks.** Overclaim: a signed receipt proves the gateway said something, not that the world matched it. Labels must say so (existing rule: never present a hash alone as proof).
**Acceptance.** v0 receipts still verify unchanged; a v1 receipt with a swapped field, a removed predecessor, or a wrong key is rejected; spec published with test vectors.
**Tests.** Known-answer vectors, tamper matrix like `verify.test.ts` M14-M23, ordering/gap detection.

## 4. Agent-to-Agent Delegation

**Problem.** One agent handing a subtask to another today requires broad grants on both.
**Exists today.** `agent_grants` (HMAC-tagged scopes, spend limit, expiry, revocation), agent registry (suspend/revoke revokes all grants), single-use tickets. **No delegation code exists.**
**Design.** A delegation is a child grant derived from a parent grant: scopes are a subset, spend limit <= remaining parent limit, expiry <= parent expiry, depth limit 1 (no recursive delegation), lineage recorded (`parent_grant_id`). Revoking the parent revokes children in the same transaction (reusing the `FOR UPDATE` order proven in #287). Delegated grants never carry `escrow:*` scopes.
**Threat model.** Privilege amplification (child broader than parent), confused deputy (child acts for a different owner), delegation cycles, revocation race (child executes after parent revoked), spend-limit double counting.
**Depends on.** a migration (additive, reversible); a Blueprint change because delegation needs an owner-visible approval surface.
**Risks.** **Must not be enabled in financial execution before its tests exist.** Feature flag default off and fail closed.
**Acceptance.** Property tests: for random parent/child pairs the child never exceeds the parent; revoke-parent-then-execute-child is denied under two-connection concurrency; depth 2 is rejected; cross-owner delegation is rejected.
**Tests.** Failing-first concurrency test as in #287; attenuation property tests; lineage query test.

## 5. Supplier Intelligence

**Problem.** Owners want help choosing suppliers; invented scores would mislead.
**Exists today.** `supplier_quotes`, `quote_revisions` (append-only), QuoteShield checks, SourceX discovery with provenance claims ("advertised, unconfirmed"), TrustRAG evidence retrieval.
**Design.** Recommendations are **evidence-linked only**: each statement cites rows (quote id, revision, hash, verification record). No reliability score is computed without an outcome history; until there is one, the output is "no history". Any LLM text is advisory, labelled, and cannot select a supplier or create an action.
**Threat model.** Prompt injection through quote or web text; fabricated evidence; a malicious supplier gaming advertised fields; leakage of one supplier's price to another.
**Depends on.** TrustRAG evidence ids staying stable.
**Risks.** Score invention; users reading a ranking as a verification.
**Acceptance.** Every sentence in an output maps to an evidence id or is dropped by a validator; zero-history suppliers show "no history"; an injected quote cannot change the ranking in the TrustArena fixtures.
**Tests.** Evidence-linkage validator test, injection fixtures, cross-supplier isolation test.

## 6. Budget extension (from the 1C audit; decision pending)

Gap: no owner-level monthly budget and no per-transaction limit (only per-procurement and per-grant). Proposed: an additive table `owner_budget_limits (owner_id, monthly_limit_lkr numeric(14,2), per_tx_limit_lkr numeric(14,2), updated_at)` and enforcement inside `BudgetGuard.reserve` in the same transaction that locks the procurement, summing `RESERVED + COMMITTED` for the calendar month. Integer minor units only; idempotent through the existing key. Configuration path is the open question: a new endpoint is not allowed by `CLAUDE.md`, so either a seed/admin script or a Blueprint amendment. Department, supplier, daily and weekly limits follow the same shape and stay spec-only. Foreign-currency quotes need FX only when a quote is not LKR; the staleness threshold must come from the configured FX plan and fail closed to `UNAVAILABLE`. Acceptance: two concurrent reserves that together exceed the monthly limit cannot both succeed (two-connection test, failing-first); an LKR-only flow passes with the FX provider absent.

## 7. Adversarial testing plan (extends TrustArena; nothing run here)

Current suites pass (25/25 core, 15/15 SourceX, 8/8 QuoteShield; ActionTwin has 7 more). Add scenario families, each with separate counts of **blocked / successful / inconclusive**: direct injection; indirect injection through quotes and web pages; malicious documents (oversized, nested, hidden text); cross-agent injection (one agent's output used as another's prompt); tool misuse (valid tool, wrong resource); privilege escalation (agent edits own grant, calls approval routes); supplier or payee substitution after approval; replay of tickets, approvals and challenge nonces; context manipulation (history truncation); malicious MCP server responses; delegation abuse (after section 4 exists). Success criteria: "blocked" is only counted when a deterministic gateway control stopped it and a decision row exists; anything decided by model text is `inconclusive`. Any `successful` result is a defect with a regression test. Report the real pass rate; do not round.

## 8. Appendix A: Penetration test scope and rules of engagement (specification only; no test has been run)

Task: Track 3 hardening preparation. Blueprint Section 13 (honest labels), CLAUDE.md non-negotiable rules.

**Authorizer:** unassigned — human to name. No test may start until a named human records authorization in writing. This document is not an authorization and records no sign-off.

**In scope (test networks and local only):**
- The gateway API (`apps/api`) run locally or on a team-owned test host, against a disposable PostgreSQL database seeded with test data only. Every route in the Blueprint Section 7 set.
- Agent credential handling, grants, approval tickets, budget reservations, execute and refund routes, owner session and cookie handling.
- The standalone receipt verifier (`tools/verifier`) and receipt tamper cases.
- The Cardano Preprod escrow flow with test ADA only, wallets created for the test, and the Aiken validator logic read from source.
- The Midnight Preview eligibility path as implemented (currently Level 2 degraded or fail-closed), and the supplier-content-as-data boundary (prompt injection through quotes, pages and files).
- The web app (`apps/web`) running locally.

**Out of scope:** mainnet or any real-money wallet; any production system or real customer data; third-party services other than their test endpoints (Blockfrost project quotas must not be stressed); denial-of-service or load beyond the documented load script; social engineering, phishing or contact with real SMEs, interviewees or teammates; physical access; the CI provider and the GitHub organisation settings; testing of other people's accounts or machines.

**Rules of engagement:**
1. Test networks only (Cardano Preprod, Midnight Preview). No real money. LKR remains a simulated budget and no conversion is shown.
2. Use only credentials and wallets created for the test. Never commit, print or paste a seed phrase, private key, API key or session cookie into a report or ticket.
3. Test data only. If real personal data is found, stop, do not copy it, and report the location.
4. Record every action with time, target and tool in a private test log. Findings reference test logs by id; no secrets inside.
5. Destructive actions (database wipe, `pnpm seed` on a registered database, deleting evidence, force push) are forbidden. Use a throwaway database.
6. Findings are reproduced with the smallest proof, then stopped. No persistence, no pivoting to other systems.
7. Label results honestly: confirmed (reproduced), plausible (reasoned, not reproduced), not tested, blocked (with reason). Never report a hash alone as proof that an event happened.

**Data handling:** test data and logs stay on the tester's machine or the team's private store until a report is filed; the public repository receives only sanitised findings after the owner of the affected code agrees. Delete test databases and wallets' secrets after the engagement.

**Stop conditions:** a secret is exposed; an authorization bypass or financial-integrity bug is confirmed (stop, report privately at once, do not exploit further); any step would touch mainnet, real money or a production system; the test would need a credential or signature the tester does not hold; the authorizer withdraws consent.

**Report format:** one entry per finding: id, title, severity (critical, high, medium, low, info) with the stated rubric, affected path and commit, preconditions, reproduction steps, observed result, expected result, impact, status label (confirmed, plausible, not tested, blocked), suggested fix, retest result. A summary lists what was in scope, what was not tested and why. Fixes to security-critical paths need a non-author reviewer (D42).

## 9. Appendix B: Key custody and identity options (analysis; nothing here is built)

**Current state, from the repo:**
- Receipt signing key: Ed25519 private key supplied through the `RECEIPT_SIGNING_PRIVATE_KEY` environment variable (`apps/api/src/main.ts`); receipts are signed only when it is set and is not a placeholder. Only the public key is committed (`keys/receipt-signing-public.json`); `tools/keygen` creates keys. The key lives in process memory and the host environment.
- Grant integrity key: an HMAC key supplied to `buildApp` as `integrityKey` protects stored grants.
- Midnight issuer key: no issuer key custody exists in the repo. The issuer pin (`allowlistedIssuerRefHex`) is not wired in the API path. Custody design remains open.
- Owner identity: a seeded demo owner login from environment values, an in-memory `SessionStore`, and a session cookie (`Secure` in production). Owner identity comes only from the server-side session, never from a request field (CLAUDE.md). There is no MFA and no external identity provider. Sessions are lost on restart and are not shared between instances.

**Options for signing keys (receipt, grant integrity, future issuer):**

| Option | Gain | Cost and risk | Effort |
|---|---|---|---|
| Keep env var (today) | Simple, works offline | Key visible to anyone with host or process access; no rotation record; no audit of use | none |
| Sealed local key (encrypted file, passphrase or OS keystore) | No plaintext in env or shell history | Still one host; passphrase handling; manual rotation | low |
| Cloud KMS, non-exportable key (sign API) | Key never leaves the service; access policy and use audit; rotation | Vendor dependency, network on signing path, per-call cost, needs an account (not available offline for the demo); Ed25519 support differs by provider and must be checked | medium |
| HSM (managed or on-premise) | Strongest custody and compliance story | Highest cost and operations effort; overkill for a prototype | high |

**Options for owner identity:**

| Option | Gain | Cost and risk | Effort |
|---|---|---|---|
| Demo login (today) | Works for the demo | Shared credential, no MFA, not suitable for real owners | none |
| OIDC provider with MFA (hosted identity provider) | Real accounts, MFA, recovery, audit | Vendor and redirect flow, session store must become durable, mapping of identity subject to `owner_id` must be server-side only | medium |
| Passkeys (WebAuthn) only | Phishing-resistant, no passwords | New enrolment and recovery flows; more custom code | medium to high |

**Recommendation:**
1. For the MVP and any demo: keep the env var but document it as a test-network demo key, rotate it for each environment, and never reuse it. State this honestly in labels.
2. Before any pilot with funds above test value: move the receipt signing key and the future issuer key to a cloud KMS with a non-exportable key and use audit, and publish the key registry with a rotation record. Verify Ed25519 support on the chosen provider first; if absent, treat the algorithm change as a verifier change that needs review.
3. For owners: adopt an OIDC provider with enforced MFA, keep a durable server-side session store, and map the verified identity subject to `owner_id` on the server. HSM only if a customer or regulator requires it.
4. Do not build either now: both touch security-critical paths (`apps/api` auth, `keys/`, receipts) and need a non-author reviewer.

**CLAUDE.md interaction:** owner identity must stay server-session only. An OIDC callback may create the session, but no request field may carry an owner id. No new endpoints are allowed outside Blueprint Section 7: an OIDC callback is a new route, so adopting it needs a Blueprint amendment decision recorded in `docs/DECISIONS.md` before any build. Never commit seed phrases, private keys or API keys applies to KMS credentials too. Test networks only: KMS or HSM use must not imply mainnet readiness.

# SEYVIXA Next-Generation Roadmap

Written 2026-12-12 against `main` `609094c`. Evidence and per-task status live in `SEYVIXA-IMPLEMENTATION-TRACKER.md`; designs live in `SEYVIXA-INNOVATION-SPECS.md`. This file is the plan, not a status report.

## Where the system actually is
- Engineering baseline is green on Node 24.10 locally and Node 26.13.1 in Docker (typecheck, unit, Postgres-backed API 419+50, budget 34, `next build`, secret scan, gitleaks).
- Cardano Preprod escrow lock and release are documented as live (README, `DV4`); a live **gateway-managed refund** has not been run. The refund state machine is a model not wired to the gateway.
- Midnight: UI shows Level 2 Simulated. The documented Preview transaction used a simulated issuer. Independent proof verification and a real issuer are not done. #285 and #289 move this forward but are unreviewed.
- Budget is LKR-only simulated; no owner monthly limit; FX provider is a library that nothing in the gateway calls.
- No non-author review exists for #265, #267-#271 or any open PR; branch protection is unverified; genuine SME interviews: 0.

## P0: authorization, financial integrity, independent verification, security defects
1. Non-author D42 review of #285, #289, #287, #290, #291, #292 (human).
2. Compiled-contract ledger decoder on the live Midnight path so "exact decoding" is true on the real indexer (blocked: dependency decision, Preview credentials).
3. Wire the issuer pin into the API path (`allowlistedIssuerRefHex` is never passed today).
4. Branch protection with a second approver account (human, admin).
5. Cross-path deadlock test (grants, budget, escrow, refund).
6. Decide refund-amount bounding (F6) and whether the refund state machine replaces the ad hoc path.

## P1: real issuer, refund completion, reliability, CI, SME validation
- Real issuer: key custody option (KMS/HSM), published registry fingerprint, revocation list publication, audit log. Needs credentials.
- Live Preprod refund through `POST /api/escrows/:id/refund` -> CIP-30 signature -> execute -> verifier Check 5 (needs a funded wallet and a human; the refund deadline makes the timing a planning constraint).
- Success-path load tests with 1,000+ requests per route and documented hardware; today only rejection/health paths are measured.
- Fix committed-test data residue (F7) so test order does not matter.
- Tighten the audit gate from critical-only to high after #291.
- Genuine SME interviews I1-I3 and usability sessions (human).

## P2: innovations (specs only)
Supplier Trust Passport, Agent Behaviour Monitoring, Universal Verifiable Action Receipts, Agent-to-Agent Delegation (never enabled in financial execution before its tests), Supplier Intelligence, owner budget limits.

## Dependencies and order
P0-1 unblocks merging everything else. P0-2/3 precede Passport. Receipts v1 precedes Behaviour Monitoring's tamper-evidence. Delegation needs the lock-order test (P0-5). Owner budget limits need a Blueprint decision first.

## Human-only dependencies
Admin rights (branch protection); named reviewers; funded Preprod wallet and a signer; Midnight Preview credentials, indexer URL, proof server and issuer key; SME participants and consent; pen-test vendor; KMS/OIDC provider choice.

## Controlled-pilot gate (what must be true first)
Reviewed and merged P0 items; branch protection verified `true`; a real issuer or an explicit decision that supplier eligibility stays "simulated" in the pilot; a live gateway refund evidenced; an owner budget limit decided; success-path load numbers on documented hardware; at least the three SME interviews genuinely logged; production key management and OIDC/MFA chosen; an independent penetration test scoped. None of these is done today.

## Not planned here
Pen-test scope, KMS/HSM and OIDC option analysis, interview kit and consent note were not written in this run (tracker task 3 `PARTIAL`).

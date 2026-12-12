# SEYVIXA TrustOS — Expected Judge Q&A (Honest Edition)

Written for: the SEYVIXA team, to rehearse before the UniHack 2026 judging.

**How to use this file.** Answers are built from `docs/blueprint-v4.4.md`, `docs/STATUS.md`, `docs/DECISIONS.md` and `docs/evidence/`. If a number or claim here disagrees with those files, those files win. Re-check every number against `docs/STATUS.md` on the day (it changes), and re-run `docs/presentation/` demo preflight (`demo-preflight.mjs`) before presenting.

**Rule for every answer:** say what is built, say what is simulated, say what is not built. Judges forgive limits; they punish overclaiming. Never say "trustless", "production-ready", "real payments", or "Midnight proves the supplier is legitimate".

**Contents**

1. Problem and product
2. Architecture and design choices
3. Technology stack (overview)
4. AI / LLM
5. Policy Gateway and security
6. Budget Guard
7. Cardano (Aiken, Mesh, escrow)
8. Midnight (Compact, ZK eligibility)
9. Receipts and the verifier
10. Database and data integrity
11. Frontend and wallet
12. Testing, evidence and DevOps
13. Business and viability
14. Team, process and honesty
15. Hostile / "gotcha" questions
16. Honest limits checklist (what we say if asked "what is not done?")
17. Claims to avoid

---

## 1. Problem and product

**Q1. What problem do you solve, in one sentence?**
SMEs are starting to let AI agents search suppliers and prepare purchases, but nothing stops an agent from spending beyond its authority. TrustOS is a gateway that makes the agent *ask*, so the owner approves the exact action with a wallet signature and the result is a verifiable receipt.

**Q2. Why procurement for SMEs?**
It is a concrete, high-stakes action (money leaves) with a clear approval moment, and small businesses lack finance controls that large firms have. It is a *first use case*, not the whole product. Only AI agents are enforced in the MVP; staff and software are a future extension.

**Q3. Who is the first user?**
A small hospitality business owner who delegates purchasing tasks to AI. This is our hypothesis (Blueprint 15). **We have not yet logged a genuine SME interview** (`docs/evidence/interview-log.md` has 0 real entries). The 8-entry dataset in the repo is clearly labelled simulated.

**Q4. Is this a product or a demo?**
A working prototype on test networks. The gateway, budget guard, receipts and verifier are real code with automated tests. Escrow and eligibility run on Cardano Preprod and Midnight Preview testnets. It is not production-ready and handles no real money.

**Q5. What is the actual user flow?**
Owner signs in, creates a procurement, an agent finds suppliers and quotes (SourceX / TrustRAG), the gateway checks policy and reserves simulated budget, supplier eligibility is checked through Midnight, the owner signs the exact action (CIP-30), ADA is locked in a Cardano escrow, the owner releases it, and a signed receipt is generated and independently verified.

**Q6. How is this different from "an agent with a spending limit"?**
A spending limit inside the agent is enforced by the thing you do not trust. Here the agent holds *no* credentials for protected actions; only the gateway can execute. The limit, the approval and the audit trail live outside the agent.

**Q7. Is there anything the AI actually decides?**
It can rank suppliers (advisory), parse intent in English / Tamil / Sinhala, and explain. It never decides permissions, approvals or payments. The gateway does (Blueprint Section 5).

---

## 2. Architecture and design choices

**Q8. Walk us through the architecture.**
Agent → Policy Gateway (`apps/api`, Fastify) → evaluate returns ALLOW / DENY / APPROVAL_REQUIRED → for protected actions the owner signs → single-use execution ticket → gateway executes via connectors / budget / chain → immutable action record → signed receipt. Postgres is the system of record. Cardano holds the escrow; Midnight holds the eligibility proof.

**Q9. Why a gateway and not smart contracts for everything?**
Policy checks must be fast, private and changeable. Blockchains are used only where independent verification between parties adds value (escrow settlement, eligibility proof). Our own Blueprint 6.9 says: the blockchain does not make the AI safe, the gateway does.

**Q10. What is the evaluate → execute split and why?**
Evaluate decides and stores an immutable action record with a hash. Execute re-validates everything at execution time (agent still active, grant not revoked, policy version, quote integrity, supplier verification) and consumes a single-use ticket. This prevents time-of-check/time-of-use (TOCTOU) problems.

**Q11. Why only three screens and a fixed set of endpoints?**
Scope discipline. The Blueprint fixes 13 product endpoints plus `/api/auth/login` and one approved addition, `POST /api/actions/simulate` (read-only, ActionTwin). We added no others.

**Q12. Where does owner identity come from?**
Only from the server-side session (HttpOnly cookie). Never from a request field. Cross-owner access returns 404, and this is tested.

**Q13. How do agents authenticate?**
Opaque `sva_` bearer tokens; only a SHA-256 hash is stored. Tokens never appear in browser code (test `SEC-02`).

**Q14. Why Postgres and not a blockchain for the audit log?**
Cost, speed and privacy. We make Postgres tamper-resistant with append-only triggers (see Section 10) and put only the hash/commitment on-chain. We do not claim the database is immutable against a DBA with superuser access.

---

## 3. Technology stack (overview)

**Q15. What is your stack?**

| Layer | What we use | Pinned version (from repo) |
|---|---|---|
| Runtime / language | Node.js, TypeScript | Node 26.13.1, TS 7.0.2, pnpm 12.23.0 (workspaces monorepo) |
| API | Fastify | 5.12.8 |
| Validation | Zod | 4.6.7 |
| Database | PostgreSQL via `pg` | `pg` 8.23.1 |
| Frontend | Next.js (App Router), React, Tailwind | Next 16.4.6, React 19.0.0, Tailwind 4.3.5 |
| Cardano contract | Aiken, Plutus V3 | Aiken compiler v1.1.24, stdlib v4.0.0 |
| Cardano off-chain | Mesh SDK | `@meshsdk/core` 1.9.1 |
| Chain data | Blockfrost-style provider | Preprod |
| Midnight | Compact + Midnight.js, proof server | Compact toolchain 0.36.0 (language 0.28.0), compact-runtime 0.21.0, midnight-js 5.0.0, proof-server image 9.0.2 |
| Wallet | CIP-30 (Lace) | signData / signTx |
| Receipt signing | Ed25519, RFC 8785 canonical JSON, SHA-256 | |
| LLM | Google Gemini (optional) | `gemini-3-flash-preview` via native `fetch` |
| Search | Serper (live SourceX discovery) | |
| Deployment | Docker / docker-compose | |

Versions live in `docs/VERSIONS.md`; check it before quoting.

**Q16. Why TypeScript end to end?**
One language for gateway, shared schemas, chain builders and frontend. Shared Zod schemas in `packages/shared` mean the web app and API cannot drift on contract.

**Q17. Why Fastify rather than Express?**
Built-in schema/validation support, speed, and good TypeScript ergonomics. It is a conventional choice; there is no deep reason beyond team familiarity.

**Q18. Why pin exact versions?**
Midnight and Cardano tooling break across releases. Our Midnight stack comes from a single "Ledger 9" row of the official compatibility matrix. Mixing versions was the biggest toolchain risk, so we pinned everything.

**Q19. Why Aiken + Mesh and not Plutus/Haskell or Lucid?**
Aiken is simpler to read and audit for a one-validator escrow. Mesh gives us transaction building and CIP-30 helpers in TypeScript. We did not benchmark alternatives; this was a "team can debug it confidently" choice (Blueprint Section 5).

**Q20. Why Compact for Midnight?**
It is Midnight's contract language for ZK circuits; there is no alternative for a Midnight contract. The compiler must run in WSL2/Linux; there is no native Windows binary.

**Q21. Did you use any libraries you wrote yourselves for crypto?**
No custom cryptography. We use Node's standard crypto for SHA-256 / Ed25519 / HMAC and an RFC 8785 canonical JSON implementation in `packages/shared`. QuoteShield enrolment is a zero-dependency Ed25519 flow built on Node crypto.

---

## 4. AI / LLM

**Q22. Where exactly is AI used?**
Six frozen capabilities: TrustRAG (advisory supplier ranking), IntentGuard AI (EN/TA/SI intent parsing), TrustArena (adversarial test benchmark), SourceX (live supplier discovery), ActionTwin AI (read-only "what would happen" simulator), QuoteShield AI (signed-quote and injection/anomaly checks).

**Q23. Is it a real LLM or rules?**
Mixed, and labelled. TrustRAG ranks in plain deterministic code by default; when `GEMINI_API_KEY` is set it can call Gemini (`gemini-3-flash-preview`), and the UI shows "LIVE AI" only if the call succeeded with a named model. The Finance Agent is deterministic and rules-based. Live Gemini and Serper runs are recorded in `docs/evidence/live-ai-integrations-audit.md`.

**Q24. Are your agents autonomous tool-calling agents?**
Not fully. The Procurement and Finance agents run from CLIs and tests; they are only partly wired into the API (decision D79). The workflow runs an advisory TrustRAG step. Full tool-calling HTTP agents are outside the MVP freeze. We do not claim an autonomous agent swarm.

**Q25. What stops prompt injection from a malicious supplier quote?**
Two layers. (1) Architecture: supplier content is treated as data, and the LLM has no permissions, so even a successful injection cannot spend or approve anything. (2) Detection: one shared injection detector (`injection-signals.ts`) used by the agent and TrustRAG, plus QuoteShield checks. TrustArena has 25/25 adversarial scenarios and QuoteShield 8/8 passing. Detection is heuristic; the architecture is the real defence.

**Q26. Can the model hallucinate a supplier or price?**
It can in principle. Mitigations: ranking uses stored, verified quotes (not free text), quotes missing quantity or delivery days are skipped, only VERIFIED suppliers are recommended (D75), and the owner approves the exact stored action, not model output.

**Q27. What does ActionTwin do and could it move money?**
It simulates an action and answers "would this be allowed / require approval". It is read-only, owner-session-only, rate-limited, and a test (`SEC-01`) asserts it never imports or calls `/api/actions/execute`.

**Q28. Is multilingual support real?**
IntentGuard handles English, Tamil and Sinhala, verified with live Gemini runs and tests. The explainer is non-overriding: it cannot change a gateway decision. We have not done a formal accuracy study.

**Q29. What if the LLM provider is down?**
The system falls back to deterministic ranking and labels it "DETERMINISTIC FALLBACK". Nothing safety-critical depends on the LLM.

**Q30. How do you know the AI results are good?**
We know they are *safe*, not that they are *optimal*. TrustArena tests whether bad inputs are blocked. We have no benchmark showing the ranking beats a human buyer.

---

## 5. Policy Gateway and security

**Q31. What does the gateway check?**
Agent active, grant exists, not expired, not revoked, integrity tag valid (HMAC over the grant), tool in scope, resource in scope, spend limit, budget available, policy version current. Reason codes include `AGENT_INACTIVE`, `GRANT_EXPIRED`, `GRANT_REVOKED`, `GRANT_INTEGRITY_FAILED`, `TOOL_OUT_OF_SCOPE`, `RESOURCE_OUT_OF_SCOPE`, `SPEND_LIMIT_EXCEEDED`, `BUDGET_EXCEEDED`.

**Q32. Can an agent bypass the gateway by calling the connector directly?**
No: connectors require a gateway credential (401 otherwise) and agents hold no connector credentials. There is a dedicated bypass-attack test (`bypass-attack.ts`). Connector responses are size-capped (256 KiB streaming cap).

**Q33. How is the owner approval protected against tampering?**
The server rebuilds the message from the stored action (canonical JSON, domain-separated) and verifies the CIP-30 `signData` signature against the registered owner key. The UI hash is not trusted. The approval carries a nonce and expiry (D83).

**Q34. What is an execution ticket?**
`svt_` + 32 random bytes, valid 5 minutes, shown once, stored only as a hash, single use (consumed under a row lock when action moves APPROVED → EXECUTING).

**Q35. SSRF and web fetching?**
The Serper connector is DNS-pinned and SSRF-hardened per the architecture notes.

**Q36. Did anyone independently review the security-critical code?**
**Not yet in the formal sense.** Our rule (D42) requires a non-author review. Review packets are prepared (`docs/runbooks/d42-review-packets.md`) but named-human sign-off is still pending. Also, PRs #265 and #267–#271 were merged without a non-author review, which we recorded as a known gap; no release tag may be made until that is resolved. We prefer to tell you than have you find it.

**Q37. Known gateway weaknesses?**
(a) The signed-escrow-tx inspection does not pin the transaction fee (D72, accepted). (b) A small race remains between the owner-grant lock and a concurrent revoke; the post-ALLOW enforced-grant check is the backstop. (c) Execute stores the transaction id, not signed CBOR, so a retry needs the owner's original signed tx.

**Q38. Rate limiting, secrets?**
ActionTwin is rate-limited. No keys, seeds or secrets are committed; Docker image excludes `keys/` except the *public* receipt key (D70). A live Docker base-image secret audit is still pending on a host with Docker Hub DNS.

---

## 6. Budget Guard

**Q39. Is the budget real money?**
No. It is a **simulated LKR budget** in an internal ledger. Test ADA is not payment for it and we never show a conversion between them.

**Q40. How do you prevent two agents overspending the same budget?**
`BudgetGuard` takes a Postgres row lock (`SELECT ... FOR UPDATE`) on the procurement, with idempotency keys. In the 10-way concurrent test, 10 parallel LKR 20,000 requests against LKR 100,000 gave exactly 5 successes and 5 `BUDGET_EXCEEDED`.

**Q41. Why exact-cent integer math?**
Floating point causes rounding errors in money. We use integer cents / `BigInt`.

**Q42. What happens if the server crashes mid-reservation?**
Reservations are in a DB transaction; there is outbox recovery and a start-up reconciliation sweep for open actions.

**Q43. Could this connect to a real ERP or bank?**
Only as a future configuration boundary. It is not built and we do not fake it.

---

## 7. Cardano (Aiken, Mesh, escrow)

**Q44. What does the Cardano part actually do?**
A small Aiken Plutus V3 validator locks test ADA with an inline datum (buyer key hash, supplier key hash, amount, refund deadline, salted action commitment). Release requires the buyer's signature and payment to the supplier. Refund requires the deadline passed plus the buyer's signature.

**Q45. Is the escrow trustless?**
**No.** It is a buyer-controlled prototype. The buyer alone decides both outcomes, so a buyer could withhold acceptance and refund even if goods arrived. It demonstrates on-chain enforcement of release/refund conditions, not neutral dispute resolution. Our UI labels it that way.

**Q46. Can Cardano verify delivery?**
No. The chain verifies transactions and validator conditions only. Delivery acceptance comes from the buyer or a trusted attestor (future).

**Q47. Which network? Real money?**
Cardano **Preprod** testnet, test ADA only. Mainnet is blocked.

**Q48. What is on-chain and what is private?**
Public: buyer and supplier key hashes, amount, deadline, commitment. Private: the purchase details and the salt. The commitment is `SHA-256("seyvixa-commit-v1" || action_hash || salt)` with a random 32-byte salt stored off-chain, so a predictable purchase cannot be guessed from the hash.

**Q49. What proof do you have it works live?**
DV4 live Preprod proof: gateway lock `39ca871d...48a`, Plutus V3 release `fe1d7ee8...14c`, and an interrupted-execute recovery `7b04a37e...917` with one `chain_transactions` row and zero duplicates. A later full browser walkthrough locked `c1cfcd44...f217` and released `5989912d...f6f6`. All are in `docs/evidence/DV4-live-preprod-proof.md`. Check them on CardanoScan Preprod before presenting.

**Q50. Is refund proven?**
Only partly. The refund path was proven by a **manual script** (Escrow B, 2 Dec), not through the gateway. The gateway's refund deadline is fixed at 7 days (D45/D71), so no gateway refund was run live. We do not claim a live gateway refund.

**Q51. What prevents someone releasing without the buyer's signature?**
The validator rejects it. Rejection evidence is under `docs/evidence/T6.7-cardano-rejections.md`.

**Q52. What if the lock transaction gets submitted but the server dies?**
The gateway stores the tx id before submitting and marks the action UNKNOWN until reconciliation sees it confirmed (P0-6). Confirmation depth defaults to 3 (a labelled prototype setting).

**Q53. Why not use a multisig or dispute oracle?**
Out of scope for the MVP (Blueprint 4.2). A multi-party lifecycle is designed, but the on-chain validator remains buyer-controlled and would need a multisig design and audit.

**Q54. Did you audit the validator?**
No external audit. It is a short validator with tests, and a non-author review is still pending (Q36).

**Q55. What would stop a malicious frontend from changing the payee?**
The gateway builds transactions from stored rows only (D45) and inspects the owner's signed transaction (outputs, script, signer, expiry) against the stored action before submitting. The frontend cannot supply the payee.

---

## 8. Midnight (Compact, ZK eligibility)

**Q56. What does Midnight do in your product?**
One credential ("Registered Supplier (simulated)") and one claim: the supplier identified by `supplier_id` holds an unexpired credential from the allowlisted issuer, proven without revealing the credential's other fields.

**Q57. Is the Midnight part real or mocked?**
The Compact contract is compiled and deployed on **Midnight Preview**, contract `0845581b...3317`. A fresh Level 1 verification ran through the real HTTP route `POST /api/suppliers/:id/verify` on 11 Dec, tx `fe55976b...4e57`, block `488478`, with a single-use replay attempt failing closed. Evidence: `docs/evidence/T5.4-midnight-eligibility.md` section 8.

**Q58. So the supplier is genuinely verified?**
No. The **issuer is simulated** ("SEYVIXA Demo Supplier Registry"). The demo shows the privacy mechanism, not real-world eligibility. The proof says the credential came from the allowlisted issuer; it does not say the issuer was honest or the data is true. Our label: "Midnight eligibility proof (simulated issuer)".

**Q59. What does the verifier learn and what stays private?**
Public: `supplier_id`, issuer reference, verification date, challenge, result. Private: credential id, issue/expiry dates and other details.

**Q60. How do you stop a supplier using someone else's credential?**
The circuit asserts `credential.subject_id == supplier_id`, and the backend sets `supplier_id` from its own quote record, never from the submitter. A public-input-only supplier id would not be enough, which is why the binding is in the circuit.

**Q61. How do you stop replay?**
Each verification starts with a gateway-issued single-use challenge (random nonce bound to procurement and supplier, short expiry). The proof must include it; used challenges are marked atomically. We tested a replay against a second challenge and it failed closed.

**Q62. What are the fallback levels?**
Level 1 = live Midnight Preview proof verified. Level 2 = simulated verification, labelled. The system reports Level 1 only when a proof really verified, and never presents simulated data as a Midnight result.

**Q63. Does the gateway verify the ZK proof itself?**
It checks through a fail-closed Preview indexer adapter (`supplier-verify.ts`) that the proof transaction/state exists on chain for that challenge. We rely on Midnight's network to have verified the proof; we do not re-implement proof verification. Receipt Check 6 honestly states that the Midnight element rests on SEYVIXA's signature and the simulated issuer.

**Q64. Revocation?**
We do not claim revocation support. The Blueprint says to state this plainly rather than imply it. (If you have implemented registry-based revocation by presentation day, update this answer; check the contract first.)

**Q65. Which tokens/fees?**
Preview tNIGHT from the faucet, DUST for fees, a local proof server (Docker image `midnightntwrk/proof-server:9.0.2`). Test networks only.

**Q66. Why Midnight and not just an off-chain document check?**
Without it, supplier documents sit with the platform and are shared with every buyer. The proof lets a supplier show eligibility without exposing credentials or trade data. With a simulated issuer, this is a demonstration of the mechanism.

---

## 9. Receipts and the verifier

**Q67. What is in a receipt?**
A signed record (`receipt.v0`, spec in `docs/receipt-spec-v0.md`): canonical RFC 8785 JSON payload, SHA-256 hash, Ed25519 signature, references to the approval, escrow and chain transactions, and the commitment/salt (in the `full` view).

**Q68. How can a third party verify it without trusting you?**
Run the standalone verifier CLI (`tools/verifier`) against the receipt and the **published public key fingerprint** `3a21702b...75bba`. It runs six checks: signature, hash integrity (offline, checks 1-2), Cardano on-chain confirmation (online, checks 3-5), and a Midnight reference note (check 6). Live receipt `49a54392-...` and the walkthrough receipt `e0f9780f-...` both returned `VERIFIED` 6/6.

**Q69. Isn't the receipt just you signing your own data?**
Partly, yes. Offline checks only prove the receipt was produced by the holder of the SEYVIXA key and not altered. The Cardano checks add independent evidence from the chain. Check 6 says plainly that Midnight rests on our signature. We never present a hash alone as proof an event happened.

**Q70. What if the private key leaks?**
Receipts could be forged. The key is only in the server environment, not git. Rotation and custody are an open decision (D40); there is no key-rotation product feature yet.

**Q71. Where is the fingerprint published?**
In the README and pitch script. Blueprint 6.8 requires a second public place outside git (slides/video/submission form), which is still pending (D41). Do not say it is externally published until it is.

**Q72. Is the server verify route trusted?**
`GET /api/receipts/:id/verify` is a convenience. The independent check is the CLI.

---

## 10. Database and data integrity

**Q73. How do you make the audit trail tamper-resistant?**
Postgres `BEFORE UPDATE OR DELETE` triggers on `actions` (payload, hash, salt, owner, type), `quote_revisions`, `supplier_signing_keys`, workflow events, `budget_ledger_entries`, `midnight_verifications` and escrow lifecycle events.

**Q74. Can an admin still edit it?**
Yes. A database superuser can drop triggers. The triggers prevent application-level and accidental tampering. The on-chain commitment and signed receipt are the defence against after-the-fact edits.

**Q75. How are migrations managed?**
Plain SQL in `apps/api/migrations/`, run by `scripts/migrate.mjs` (each file in its own transaction).

**Q76. Is there PII on-chain?**
No. The datum holds key hashes, amount, deadline and a salted commitment only.

---

## 11. Frontend and wallet

**Q77. Which wallet and standard?**
CIP-30 browser wallets (Lace). Approvals use `signData` (CIP-8); escrow transactions use `signTx`.

**Q78. How does the UI avoid showing fake data as real?**
Provenance badges, persistent labels, and explicit "Mock fixture" fallbacks when the API is unreachable. Known issue: on `/trust` the approval panel can show fixture data under a "live" badge until the owner evaluates an escrow lock (Known gaps).

**Q79. Does the browser ever see an agent token?**
No (`SEC-02`).

**Q80. Is it responsive and accessible?**
Mobile table scrolling was fixed (DV8-G2). We have not run a formal accessibility audit.

---

## 12. Testing, evidence and DevOps

**Q81. What tests exist?**
From `docs/STATUS.md` (11 Dec 2026): API 456/456 on isolated PostgreSQL, chain 38/38, web 158/158, verifier 21/21, shared 63/63, agents 34/34 (offline), plus TrustArena 25/25. Re-run before quoting; numbers change.

**Q82. What do the tests *not* cover?**
Fakes: the API chain tests use a fake chain and an in-process connector transport; live behaviour is covered by the DV4/DV5 evidence runs, not by CI. The Finance-Agent workflow path was not run locally with a database. A manual Chrome + Lace sign-off in `DV5-live-screens.md` is a human tick still open.

**Q83. CI?**
GitHub Actions (`.github/workflows/ci.yml`) runs typechecks, Postgres-backed API tests and the web build; actions are SHA-pinned.

**Q84. Performance / scale?**
A 1k-request load benchmark was recorded in the audit. We make no scalability claim beyond a single-tenant prototype. There is no multi-tenancy beyond owner-scoped queries.

**Q85. How do we reproduce the demo?**
`docs/RUN_GUIDE.md` and `docs/GO_LIVE_GUIDE.md`, `pnpm migrate`, `pnpm seed` (only on a fresh DB; it clears seeded wallet fields), and `demo-preflight.mjs`.

**Q86. Does Docker work?**
`docker compose config` passes and `.dockerignore` rules are checked, but a full live image build was blocked by Docker Hub DNS on one host (`docs/evidence/docker-secret-audit.md`).

---

## 13. Business and viability

**Q87. Who pays and how much?**
Hypothesis: the business owner pays a subscription per workflow or connected agent, plus a possible small fee on escrow-settled purchases. **Prices are not validated.** `docs/business-model.md` lists assumptions.

**Q88. Do you have customers or traction?**
No. Zero paying customers and zero genuine interviews logged. We have a discovery kit, an interview guide and a plan for a shadow-mode pilot, but have not run it. The sample dataset is simulated and labelled so.

**Q89. Why would an SME care about Cardano or Midnight?**
They shouldn't need to. The owner sees approvals and receipts. The chains give counterparties (suppliers, auditors) independent verification. No SME interviews have been run yet (genuine count 0), so whether SMEs want that is untested; if interviews show they do not, we would simplify.

**Q90. Who are the competitors?**
Procurement/spend-management tools and AI-agent guardrail products. Our difference is the combination of owner-signed exact approval, on-chain escrow and an independently verifiable receipt. We have not done a rigorous competitive analysis; don't claim one.

**Q91. Adoption path?**
Stage 1 hosted approval and escrow app for one purchasing workflow; Stage 2 SDK so other agents route actions through the gateway and emit v0 receipts; Stage 3 supplier network with reusable credentials.

**Q92. Regulatory or legal exposure?**
Real-money escrow would involve payments and custody regulation that we have not assessed. That is why the MVP is test-network only and the escrow is buyer-controlled.

**Q93. Why would suppliers join a system where the buyer controls the escrow?**
Today they wouldn't have extra protection; that is a stated limit. A future attestor or dispute mechanism would address it.

---

## 14. Team, process and honesty

**Q94. Who built what?**
Abdul: gateway, schema, shared package, policy. Afnan: Midnight, UI polish, stepper. Divejikan: chain services, receipts and verifier, live Preprod proof. Prabhath and Shahnas earlier work (budget, UI), with cards reassigned in D84. (Check `docs/guide.md` for the current mapping.)

**Q95. How much of the code did AI write?**
The project uses AI agents in its workflow (task cards, autonomous agents under D73, AI pre-reviews). Say this plainly. The accountable decisions (scope, labels, security rules) are in `docs/DECISIONS.md`, and humans own merge approvals; note that D42 non-author sign-offs are still pending.

**Q96. Where is the source of truth?**
`docs/blueprint-v4.4.md`. If code and Blueprint disagree, the Blueprint wins and the conflict is reported.

**Q97. What changed from the original plan?**
The Blueprint went through v4.0 → v4.4. ActionTwin, QuoteShield, SourceX and the Agent Registry were added through documented decisions, and `POST /api/actions/simulate` was the single approved endpoint addition.

**Q98. How did you handle the Midnight toolchain risk?**
A spike deployed early (T5.2), one pinned compatibility row, and a labelled fallback so the demo never fakes a Level 1 result.

---

## 15. Hostile / "gotcha" questions

**Q99. "Isn't this just a database with a blockchain sticker?"**
The gateway and budget guard are deliberately off-chain. The blockchain parts do three things a database can't: a validator holds and enforces escrow conditions, the commitment ties locked funds to what the owner signed, and anyone can check the settlement transaction on a public explorer. We also admit the escrow is buyer-controlled and Midnight's issuer is simulated.

**Q100. "Your README says 95% done. What's the missing 5%?"**
Human-only items: genuine SME interviews, named-human D42 reviews and branch protection, external fingerprint publication, final narrated video, release tag, and manual wallet sign-off ticks. Not engineering gaps in the happy path.

**Q101. "Show me a case where it blocks the agent."**
Demo: evaluate with a spend above the grant limit, a revoked grant, a tampered grant, `payroll.csv` file read, a concurrent budget overrun, or a malicious quote. Each returns a reason code and writes a `policy_events` row.

**Q102. "What if the owner's wallet is compromised?"**
Then an attacker could sign approvals. The system protects against the *agent*, not against a compromised owner key. There's no multi-approver or hardware-key policy in the MVP.

**Q103. "What if the gateway itself is compromised?"**
It is the trusted component. Compromise lets an attacker create actions, though not forge the owner's wallet signature on a lock transaction. Receipts and settlement can still be checked against the chain. We make no claim that the gateway is itself hardened beyond what the tests show.

**Q104. "Why should we believe your Midnight tx is real?"**
Look it up on the Midnight Preview indexer/explorer: tx `fe55976b...4e57`, block `488478`; and see `docs/evidence/T5.4-midnight-eligibility.md`. Have the full ids ready on a slide.

**Q105. "Why didn't you run a refund live?"**
Refund deadline is fixed at 7 days (D45, confirmed D71) so a live gateway refund cannot happen in a demo. The refund path is proven by a separate manual test escrow, and shown as a recorded transaction, not part of the live purchase.

**Q106. "Is the LKR-to-ADA amount real?"**
No conversion is shown. The LKR budget is simulated; the test ADA is a fixed demo value.

**Q107. "Could you launch this to real SMEs next month?"**
No. We would need: external security audit, a non-simulated issuer for eligibility, a neutral escrow/dispute design, key custody and rotation, real-payment compliance review, and genuine customer discovery.

**Q108. "What did you cut and why?"**
Multi-agent marketplace, policy studio, advanced dispute resolution, multi-chain, real-money rails, more than three screens, an LLM-backed Finance Agent. Cut to keep the trust boundary solid.

**Q109. "What was the hardest technical problem?"**
Making execution safe under interruption: a lock transaction submitted while the server crashes. We solved it by storing the tx id before submit, marking the result UNKNOWN, and reconciling on retry or start-up. Runner-up: Midnight toolchain pinning and binding the proof to a specific supplier and challenge.

**Q110. "What would you do with another month?"**
Genuine SME interviews; non-author security review and an external audit; multisig / attestor escrow; a real credential issuer; revocation; key rotation; the full tool-calling agent integration.

---

## 16. Honest limits checklist ("what is not done?")

Say these before a judge finds them:

- Zero genuine SME interviews and zero customers.
- Escrow is buyer-controlled, not neutral or trustless; no delivery verification.
- Midnight issuer is simulated; eligibility is not real-world verification.
- No live gateway refund (manual-script refund only).
- Non-author D42 security review pending; PR #265 and #267–#271 merged without it.
- Procurement and Finance agents not fully wired as tool-calling agents in the API; the Finance Agent is rules-based.
- Fee not pinned in signed-tx inspection (D72).
- Receipt-key fingerprint not yet published outside git (D41); key custody/rotation open (D40).
- Final narrated video, release tag and some manual wallet sign-offs still open.
- Test networks only; simulated LKR budget; single tenant.

## 17. Claims to avoid

- "Trustless", "decentralised escrow", "production-ready", "audited".
- "Midnight verifies the supplier is legitimate / KYB'd."
- "Blockchain makes the AI safe." (The gateway does.)
- "Real payments", any LKR ↔ ADA conversion.
- "Fully autonomous agents" or "agents that spend".
- Any claim that SMEs have validated the product, or any traction number (no genuine interviews exist).
- "Receipt hash proves the payment happened."
- Anything in `docs/presentation/judge-faq.md` or the pitch that is stricter or looser than `docs/STATUS.md`.

---

### Note on consistency

`docs/presentation/judge-faq.md` Q4 previously said Midnight showed only "LEVEL 2 — Simulated verification". It now matches `docs/STATUS.md` (live Preview Level 1 pass on 11 Dec, simulated issuer, Level 2 fallback without env vars). If they diverge again, the Blueprint and `STATUS.md` take precedence.

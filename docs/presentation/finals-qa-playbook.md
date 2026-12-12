# SEYVIXA TrustOS — Finals Physical Q&A Playbook

Written for: the SEYVIXA team, to rehearse the in-person judge Q&A at the finals.

Companion to [judge-qa.md](judge-qa.md) (full written answers, 110 questions). This file is the *spoken* version: short answers, who speaks, what to show, and what to do when something breaks.

**Assumptions (fix these once you know the real format):** a panel of a few judges, a few minutes of presentation/demo followed by open questions, a laptop on stage, possibly flaky venue Wi-Fi. If the format differs, only Sections 1 and 6 need changing.

**Source of truth for every number:** `docs/STATUS.md`. Re-read it the night before.

---

## 1. Ground rules for answering live

1. **Answer first, then stop.** 20–30 seconds. Let the judge ask the follow-up.
2. **Structure: Built → Simulated → Not built.** One sentence each, only as many as the question needs.
3. **Own the limit before they find it.** "That part is simulated: here is exactly how." Judges reward this; they punish being caught.
4. **Never bluff a number or a mechanism.** Say: "I don't have that figure memorised; it is in `docs/STATUS.md` / the evidence file, and I'll show you." Then show it.
5. **One speaker per question.** The owner of that area answers; others add only if asked. Do not talk over each other.
6. **Never argue.** If a judge says something is wrong, say "fair point, here's what we did and didn't do," and move on.
7. **Bridge back to the trust boundary** when drifting: "The key point is the agent can't spend, the gateway decides, the owner signs."

**Safe phrases**
- "That is a limit of the prototype, and we label it as such in the UI."
- "We tested that; the test is `<name>`, I can run it."
- "We haven't done that yet. Here is what we would do."
- "That's outside our MVP scope on purpose (Blueprint 4.2)."

---

## 2. Who answers what (confirm with the team before the day)

| Topic | Primary speaker | Backup |
|---|---|---|
| Problem, business, SME interviews, roadmap | Abdul | Anyone |
| Gateway, policy, budget, security, database | Abdul | Divejikan |
| Cardano escrow, Aiken, Mesh, receipts, verifier | Divejikan | Abdul |
| Midnight, Compact, ZK eligibility | Afnan | Divejikan |
| Frontend, UX, wallet flow | Afnan | Divejikan |
| AI / LLM, TrustRAG, QuoteShield, TrustArena | Abdul | Afnan |

If you are not the primary and the judge addresses you directly, answer briefly and say "my teammate X can go deeper."

---

## 3. Spoken answers (30-second versions)

### Opening questions

**"What is it, in one sentence?"**
"A trust layer for AI agents that buy things for small businesses. The agent can't spend; our gateway checks every action, the owner approves the exact action with a wallet signature, and the result is a receipt anyone can verify."

**"Why would anyone need this?"**
"SMEs are starting to let AI agents handle purchasing, but nothing stands between an agent and the money. We put that boundary outside the agent. Our first use case is procurement; the same gateway can later protect other protected actions."

**"Is it real or a demo?"**
"A working prototype on test networks. Gateway, budget guard, receipts and verifier are real code with automated tests. Cardano runs on Preprod, Midnight on Preview. No real money."

### Tech stack

**"What's your stack?"**
"TypeScript monorepo. Fastify and Zod for the gateway, PostgreSQL for state, Next.js 16 with React 19 for the UI. Cardano: an Aiken Plutus V3 validator and Mesh SDK. Midnight: a Compact contract with Midnight.js. Receipts are Ed25519-signed canonical JSON. Gemini is optional for the AI parts."

**"Why those choices?"**
"One language end to end with shared schemas, so web and API can't drift. Aiken is easy to audit for a single-validator escrow. Versions are pinned because Midnight and Cardano tooling breaks across releases."

**"Did you write custom cryptography?"**
"No. Standard Node crypto for SHA-256, Ed25519 and HMAC, plus RFC 8785 canonical JSON."

### AI

**"What does the AI actually do?"**
"It ranks suppliers, parses intent in English, Tamil and Sinhala, and simulates actions. It never decides permissions or payments. The gateway does."

**"Isn't an LLM-controlled agent dangerous?"**
"That is the point of the design. The agent holds no credentials for protected actions, supplier content is treated as data, and the owner approves the exact stored action. Even a successful prompt injection can't spend. We also have a 25-scenario attack benchmark, 25 of 25 passing."

**"Is it autonomous?"**
"Not fully, and we don't claim that. The agents are only partly wired into the API; the Finance Agent is rules-based. The MVP proves the control boundary, not an agent swarm."

### Gateway and security

**"How do you stop an agent overspending?"**
"Postgres row locks on the budget. In our concurrency test, ten parallel LKR 20,000 requests against LKR 100,000 produced exactly five successes and five blocked."

**"Can the agent bypass your gateway?"**
"No. Connectors require a gateway credential and agents hold none. We have a bypass-attack test."

**"Has the security been reviewed?"**
"By automated tests and AI pre-reviews. A named non-author human review is still pending, and one batch of pull requests merged without it. We recorded that as a known gap and won't tag a release until it's closed."

### Cardano

**"Is the escrow trustless?"**
"No. It's a buyer-controlled prototype: the buyer decides release and refund. It shows on-chain enforcement of conditions, not neutral dispute resolution."

**"Can Cardano confirm delivery?"**
"No. It verifies transactions and validator rules. Delivery acceptance comes from the buyer, or in future a trusted attestor."

**"Prove it ran."**
"Live on Preprod: lock `c1cfcd44...f217`, release `5989912d...f6f6`. We can open them on CardanoScan now."

**"Has the refund been tested?"**
"The refund path was proven with a manual script on a separate test escrow. Through the gateway the refund deadline is fixed at seven days, so we haven't run a live gateway refund."

### Midnight

**"Is Midnight real here?"**
"Yes on the testnet: the contract is deployed on Midnight Preview, and a Level 1 verification went through our HTTP route, tx `fe55976b...4e57`. But the credential issuer is simulated, so it demonstrates the privacy mechanism, not real supplier legitimacy."

**"What does the verifier learn?"**
"The supplier id, issuer reference, date, challenge and the valid/invalid result. Credential id and dates stay private."

**"How do you stop replay or credential borrowing?"**
"A single-use challenge is bound to the procurement and supplier, and the circuit asserts the credential's subject equals the supplier being evaluated."

### Receipts

**"Why trust your receipt?"**
"You don't have to trust us alone. A standalone CLI verifier checks the signature against a published key fingerprint, and checks the Cardano transactions on-chain. It returned VERIFIED on all six checks for our live receipts. Check 6, Midnight, honestly states it rests on our signature because the issuer is simulated."

### Business

**"Do you have customers?"**
"No, and no genuine interviews logged yet. We have an interview kit and pilot plan. The sample dataset in the repo is labelled simulated."

**"Who pays?"**
"Hypothesis: the business owner, a subscription per workflow or agent, plus a possible small fee on escrow-settled purchases. Pricing is unvalidated."

**"What would you need to go to production?"**
"An external audit, a real credential issuer, a neutral escrow or dispute design, key custody and rotation, payment-regulation review, and real customer discovery."

---

## 4. "Show me" requests — have these ready in tabs

Open these **before** the session. Do not search live.

| Judge says | Show |
|---|---|
| "Show me the escrow on-chain" | CardanoScan Preprod tabs for lock and release txs (full ids from `docs/evidence/DV4-live-preprod-proof.md`) |
| "Show me Midnight" | Evidence file `docs/evidence/T5.4-midnight-eligibility.md` section 8 and the Preview explorer/indexer link |
| "Verify a receipt independently" | Terminal with the verifier CLI command pre-typed: `tools/verifier/src/cli.ts` plus the receipt JSON and fingerprint `3a21702b...75bba` |
| "Show tamper detection" | Tamper demo script (T8.4): edit a receipt, verifier fails |
| "Show the agent being blocked" | A request over the spend limit, a revoked grant, or a `payroll.csv` read: show reason code and `policy_events` row |
| "Show the budget race" | The 10-way concurrency test output |
| "Show the tests" | Terminal with last green run of API, chain, web, verifier suites |
| "Where does it say what's simulated?" | UI labels: "Simulated LKR budget", "Midnight eligibility proof (simulated issuer)", "buyer-controlled prototype" |
| "Show the code for X" | VS Code open with `apps/api/src/policy.ts`, `contracts/cardano/validators/escrow.ak`, `contracts/midnight/eligibility/supplier_eligibility.compact` |

Also keep open: `docs/STATUS.md` and `docs/blueprint-v4.4.md`, to answer "what's not done" with evidence.

---

## 5. If something breaks live

| Failure | What to say and do |
|---|---|
| Wi-Fi down | "Chain checks need network; here is the recorded run and the explorer screenshots." Use recorded demo video and saved evidence. Offline verifier checks 1–2 still work without internet. |
| API / DB won't start | Show the recorded demo; show test output; do not improvise a fix on stage. |
| Wallet popup fails | Use the recorded signing step; say plainly it's a wallet-extension issue. |
| Testnet slow or tx not confirming | "Preprod confirmation takes a few blocks. Here is a previous confirmed transaction." Don't claim confirmation you haven't seen. |
| Midnight proof server not running | The system shows the labelled fallback, not a fake Level 1. Say so: "This is the honest fallback working as designed." |
| Judge finds a bug | "Good catch. We'll note it." Reproduce only if quick; never deny it. |

**Never:** fake a result, edit a database row to make a demo pass, or claim something succeeded that you didn't see succeed.

---

## 6. Trap questions and safe handling

| Trap | Handling |
|---|---|
| "So the blockchain makes the AI safe?" | "No. The gateway makes the AI safe. The chain makes settlement and eligibility independently verifiable." |
| "Is this trustless?" | "No. Buyer-controlled prototype escrow and a simulated issuer. We label both." |
| "How much is done?" | "About 95% by our own estimate; the remainder is human-only: interviews, named reviews, video, release tag. Engineering for the happy path is done and tested." |
| "Did AI write this?" | "We used AI agents heavily in development, under written rules and decisions (`docs/DECISIONS.md`). Humans set scope and approve merges; non-author security sign-off is still pending." |
| "What if the owner's wallet is stolen?" | "Then an attacker could approve. We protect against the agent, not a compromised owner key. Multi-approver or hardware-key policy is future work." |
| "What if the gateway is compromised?" | "It's the trusted component. It still can't forge the owner's signature on the lock transaction, and settlement can be checked against the chain. We don't claim the gateway is hardened beyond what tests show." |
| "LKR to ADA?" | "There is no conversion. LKR is a simulated budget; test ADA is a fixed demo amount." |
| "Show real customers/traction." | "We have none yet. We'd rather say that than invent it." |
| "Why not just use a database?" | "The gateway and budget are deliberately off-chain. Chains add three things: a validator that enforces escrow rules, a commitment binding the funds to what the owner signed, and public checkability. We also admit the limits of each." |

---

## 7. Day-before checklist

- [ ] Re-read `docs/STATUS.md`; update any number you quote.
- [ ] Run `demo-preflight.mjs` and the full test suites; screenshot the green output.
- [ ] Confirm test ADA balance and Lace wallet on Preprod; confirm Midnight proof server and env vars.
- [ ] Open all "show me" tabs (Section 4); full tx ids copied into a notes file.
- [ ] Recorded demo video on the laptop (offline fallback).
- [ ] Publish the receipt-key fingerprint in the slides/video (D41), so you can say it's in a second place.
- [x] `judge-faq.md` Q4 (Midnight) now matches `docs/STATUS.md`.
- [ ] Rehearse out loud, with teammates playing hostile judges, using Section 6 and `judge-qa.md` Sections 15–16.
- [ ] Agree who speaks on which topic (Section 2).

## 8. One-breath summary to end on

"The agent can't spend. The gateway decides. The owner signs the exact action. Cardano holds a buyer-controlled test escrow, Midnight shows supplier eligibility without exposing credentials, and the receipt can be verified without trusting us. It's a prototype on test networks, and we've told you exactly which parts are simulated."

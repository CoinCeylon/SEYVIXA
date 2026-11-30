# BE — Records, decisions and lead housekeeping

**Status: READY. Can run any time, in any order with BA to BD.** Documentation only. No code. Abdul decides every DECISIONS entry. Claude only drafts them.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md`, `docs/DECISIONS.md` and this card. Do only this bundle, then stop and report.

## Tasks

| Item | Task |
|---|---|
| E1 | Draft DECISIONS entries for Abdul to approve: D57 wallet registration (T2.2, code only, no route, option A), D58 approvals (T2.3), D59 read tools (from BC), plus a T1.4 connectors entry that is missing (internal service, credential rule, no published port). Use the numbering Abdul gives. |
| E2 | Refresh `docs/STATUS.md` from `development` after each merge: what exists, open work, known gaps. Keep claims no bigger than what is built. |
| E3 | Confirm T1.5 against `policy_events` and `decision_log`: list what exists and what the guide row still needs. Report only. |
| E4 | List every PR merged without a recorded second review (D42), with its paths, so Abdul can assign reviewers. Start from PR #67. |
| E5 | Update `docs/prompts/README.md` ("Who works on what now") after each assignment Abdul makes. |

## Abdul-only items (list them, do not do them)

- Fill the blank in D40 (private key transfer channel). Confirm D37.
- Publish the receipt-key fingerprint in a second public place (Blueprint 6.8).
- Set branch protection on `development` and `main`.
- Request GitHub access (deadline 5 Dec) and the submission checklist (guide 8.3).
- I2 discovery interview. Claims check before the 13 Dec freeze.
- Decide what to do with the local-only branches: `docs/abdul/decisions-d1-d48`, `feat/abdul/T0.2a-compose-networks`, and the stale `feat/abdul/T1.2a-policy-check` with an uncommitted `DECISIONS.md` in the main folder.

## Rules

Report conflicts between STATUS, the guide and the Blueprint. Never settle them silently. The Blueprint wins.

## Definition of done

Drafts and the review list are in the PR or the chat. STATUS matches `development`. Stop and report.

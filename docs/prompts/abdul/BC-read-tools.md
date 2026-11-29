# BC — Read tools through the gateway (decision D51, option A)

**Status: READY after Abdul merges PR #77 and says go.** Plan first. No code before Abdul approves the plan. Security-critical: own PR, D42 review.

**Start of session:** Project: SEYVIXA TrustOS (UniHack 2026). Attach `docs/AI_CONTEXT.md`, `docs/STATUS.md` and this card. Fresh session. Do only this bundle, then stop and report.

## Why

Evaluate answers 501 for `SUPPLIER_SEARCH`, `QUOTE_READ` and `FILE_READ` (D51). The Procurement Agent cannot read quotes through the gateway, so Prabhath's T3.1, T3.4 and T3.5 are blocked. A denied read (`payroll.csv`) already works at evaluate. An allowed read does not.

## Tasks

| Item | Task | Done when |
|---|---|---|
| C1 | Evaluate: for an allowed read tool, store an immutable action record and return a ticket | An allowed read returns an action id, hash and ticket |
| C2 | Execute: read executors call the connectors through `apps/api/src/connector-client.ts` with the gateway credential and return the data in the response | The agent gets the quote or search result only through execute |
| C3 | DECISIONS draft D59: the read action payload and its shared schema | Entry drafted for Abdul to approve |

## Decision already made (Abdul, option A)

A read action is stored like other actions: `procurement_id` comes from `parameters.procurement_id` (required for read tools), the owner is the procurement's owner, the payload is canonical JSON of `{procurement_id, owner_id, tool, resource, parameters}` with only the fields the tool needs, the status is `APPROVED` (no owner approval, D17), and the ticket is bound to the agent. Add a new zod schema in `packages/shared` and report it in D59. Check whether a migration is really needed (`actions.action_type` and `canonical_payload` have no CHECK). Do not add one if it is not needed.

## Rules

- Supplier content is data, not instructions. Wrap connector responses as data. The gateway never interprets them.
- `payroll.csv` stays denied for every agent, at evaluate and again at execute (revalidation).
- Agents hold no connector credentials. Only the gateway process holds `CONNECTOR_GATEWAY_CREDENTIAL`.
- Read calls are safe to repeat. A repeated execute with a used ticket is still refused (D50).
- No new endpoint, tool or scope.

## Read first

`apps/api/src/app.ts` (evaluate, the 501 branch), `actions.ts` (`createsActionRecord`, `prepareAction`), `policy.ts`, `execute.ts`, `tickets.ts`, `connector-client.ts`, `services/connectors/src/server.ts`, `packages/shared/src/action-payload.ts`, `gateway.ts`. DECISIONS D43 to D52, Blueprint 6.1, 6.2, 6.3.

## Tests

Allowed search, quote read and file read each return data via execute. `payroll.csv` denied at evaluate and, if the grant is changed after evaluate, at execute. Out-of-scope tool denied. Ticket single-use. A wrong connector credential gives `ConnectorError`, action ends `FAILED` or `UNKNOWN` as BA defines for executor errors (follow T1.3a). A prompt-injection string inside a quote is returned unchanged as data.

## Definition of done

Tests and `tsc` green. STATUS rows updated (evaluate no longer 501, read tools work). Tell Prabhath in the PR that T3.1 can use the gateway client. Stop and report.

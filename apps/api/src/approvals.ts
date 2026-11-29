// T2.3, Blueprint 6.2, 6.5 and 7 (POST /api/approvals); decisions D15, D17, D37, D52.
// The owner approves one exact purchase by signing the message {domain, action_hash, nonce, expires_at} with the
// wallet registered in T2.2 (CIP-30 signData). The server builds that message from the stored action. The request
// supplies only the action id and the signature; the owner comes from the session. Nothing here logs.
import { canonicalize } from "@seyvixa/shared";
import { inspectCoseSign1ProtectedHeader, verifyCip30OwnerApproval } from "@seyvixa/verifier/verify";
import type { Queryable } from "./agent-auth.ts";
import { getOwnedAction, getOwnerWallet, recordApproval } from "./owner-scope.ts";
import type { PolicyCaller } from "./policy.ts";
import { createTicket } from "./tickets.ts";
import { bech32Bytes, publicKeyFromCoseKey } from "./wallet-registration.ts";

export const APPROVAL_DOMAIN = "seyvixa-approval-v1";

export type ApprovalFailure =
  | "NOT_FOUND"
  | "WRONG_ACTION_TYPE"
  | "NOT_PENDING_APPROVAL"
  | "APPROVAL_EXPIRED"
  | "WALLET_NOT_REGISTERED"
  | "INVALID_SIGNATURE"
  | "NONCE_REUSED";

export type ApprovalResult =
  | { ok: true; ticket: string; ticketExpiresAt: Date; actionHash: string }
  | { ok: false; code: ApprovalFailure };

const HEX_RE = /^([0-9a-f]{2})+$/;

// The exact text the wallet must sign for a stored action (canonical JSON, UTF-8; the client hex-encodes it).
export function approvalMessage(input: { action_hash: string; nonce: string; expires_at: string }): string {
  return canonicalize({ domain: APPROVAL_DOMAIN, ...input });
}

export async function approveAction(
  db: Queryable,
  input: { ownerId: string; actionId: string; signature: string; key: string },
  now: Date,
): Promise<ApprovalResult> {
  const fail = (code: ApprovalFailure): ApprovalResult => ({ ok: false, code });
  const { ownerId, actionId, signature, key } = input;

  const action = await getOwnedAction(db, ownerId, actionId);
  if (action === null) return fail("NOT_FOUND");
  // D17: the purchase approval is a message signature on the lock. Release and refund use a transaction signature.
  if (action.action_type !== "ESCROW_LOCK") return fail("WRONG_ACTION_TYPE");
  if (action.status !== "PENDING_APPROVAL") return fail("NOT_PENDING_APPROVAL");

  // The message comes from the stored action, never from the request.
  let nonce: unknown;
  let expiry: unknown;
  try {
    const payload = JSON.parse(action.canonical_payload) as { nonce?: unknown; expiry?: unknown };
    nonce = payload.nonce;
    expiry = payload.expiry;
  } catch {
    return fail("NOT_FOUND");
  }
  if (typeof nonce !== "string" || typeof expiry !== "string") return fail("NOT_FOUND");
  const expiresAt = new Date(expiry);
  if (Number.isNaN(expiresAt.getTime()) || now.getTime() >= expiresAt.getTime()) return fail("APPROVAL_EXPIRED");

  const wallet = await getOwnerWallet(db, ownerId);
  if (wallet === null) return fail("WALLET_NOT_REGISTERED");

  if (!HEX_RE.test(signature) || !HEX_RE.test(key)) return fail("INVALID_SIGNATURE");
  // The signed header address must be the registered address, and the COSE key the registered key.
  const header = inspectCoseSign1ProtectedHeader(signature);
  if (header === null || header.addressBytes === null) return fail("INVALID_SIGNATURE");
  if (Buffer.compare(Buffer.from(header.addressBytes), Buffer.from(bech32Bytes(wallet.owner_address))) !== 0) {
    return fail("INVALID_SIGNATURE");
  }
  if (publicKeyFromCoseKey(key) !== wallet.payment_pubkey) return fail("INVALID_SIGNATURE");
  const payload = { domain: APPROVAL_DOMAIN, action_hash: action.action_hash, nonce, expires_at: expiry };
  const valid = await verifyCip30OwnerApproval({ payload, signature, key, ownerKeyHash: wallet.payment_key_hash });
  if (!valid) return fail("INVALID_SIGNATURE");

  // D52: the ticket follows the approval, for the owner session caller, with the action's stored policy version.
  const caller: PolicyCaller = { kind: "owner", ownerId };
  const ticket = createTicket({ actionHash: action.action_hash, caller, policyVersion: action.policy_version }, now);
  const stored = await recordApproval(db, {
    ownerId,
    actionId,
    nonce,
    approvalExpiresAt: expiresAt,
    signature,
    ticket,
    now,
  });
  if (!stored) {
    // Lost a race, or the nonce was already used: re-read to say which.
    const again = await getOwnedAction(db, ownerId, actionId);
    return fail(again !== null && again.status !== "PENDING_APPROVAL" ? "NOT_PENDING_APPROVAL" : "NONCE_REUSED");
  }
  return { ok: true, ticket: ticket.ticket, ticketExpiresAt: ticket.expiresAt, actionHash: action.action_hash };
}

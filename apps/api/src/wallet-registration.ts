// T2.2, Blueprint 6.5 ("Wallet registration") and Section 13: proof that the owner controls the key behind a
// Cardano testnet payment address. The server issues a single-use challenge. The wallet signs it with CIP-30
// signData (CIP-8, COSE_Sign1 + COSE_Key). The server checks the signature and stores the address, the public
// key and the payment key hash on the owner record.
//
// Rules in this file:
//  - The owner id comes from the caller (the server-side session). Nothing about the owner is read from the request.
//  - The public key and the key hash come out of the signature itself. The key hash is derived here (Blake2b-224
//    inside the pinned @meshsdk/core 1.9.1 checkSignature) and compared with the credential in the address.
//  - Only key-hash testnet addresses are accepted. Script addresses, mainnet addresses and bad strings are refused.
//  - The challenge is used exactly once, in the same statement that stores the key.
// No HTTP route here: Blueprint 7 has no registration endpoint (decision pending). Nothing here logs.
import { randomBytes } from "node:crypto";
import { checkSignature } from "@meshsdk/core";
import { canonicalize } from "@seyvixa/shared";
import { extractTestnetPaymentKeyHash, encodeTestnetEnterpriseAddress } from "@seyvixa/verifier/chain-reader";
import { inspectCoseSign1ProtectedHeader } from "@seyvixa/verifier/verify";
import type { Queryable } from "./agent-auth.ts";
import { completeWalletRegistration, findOpenRegistrationChallenge, insertRegistrationChallenge } from "./owner-scope.ts";

export const REGISTRATION_DOMAIN = "seyvixa-register-v1";
export const REGISTRATION_CHALLENGE_TTL_MS = 5 * 60 * 1000;

const HEX_RE = /^([0-9a-f]{2})+$/;
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

export type RegistrationChallenge = {
  domain: typeof REGISTRATION_DOMAIN;
  nonce: string;
  owner_id: string;
  expires_at: string;
};

export type RegistrationChallengeView = {
  challenge: RegistrationChallenge;
  // The exact text the wallet must sign (canonical JSON, UTF-8). The client hex-encodes it for signData.
  message: string;
};

export type RegisterWalletResult =
  | { ok: true; owner_address: string; payment_pubkey: string; payment_key_hash: string }
  | { ok: false; reason: RegisterWalletFailure };

export type RegisterWalletFailure =
  | "INVALID_ADDRESS"
  | "NO_OPEN_CHALLENGE"
  | "INVALID_SIGNATURE"
  | "CHALLENGE_NOT_USABLE"
  | "ALREADY_REGISTERED";

export function registrationMessage(challenge: RegistrationChallenge): string {
  return canonicalize(challenge);
}

// Issues one challenge for the session's owner. The nonce is random and unique.
export async function issueRegistrationChallenge(
  db: Queryable,
  ownerId: string,
  now: Date = new Date(),
): Promise<RegistrationChallengeView> {
  const nonce = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + REGISTRATION_CHALLENGE_TTL_MS);
  await insertRegistrationChallenge(db, ownerId, nonce, expiresAt);
  const challenge: RegistrationChallenge = {
    domain: REGISTRATION_DOMAIN,
    nonce,
    owner_id: ownerId,
    expires_at: expiresAt.toISOString(),
  };
  return { challenge, message: registrationMessage(challenge) };
}

// Decodes a bech32 address to its raw bytes. The caller has already validated the checksum.
export function bech32Bytes(address: string): Uint8Array {
  const data = address.toLowerCase().slice(address.lastIndexOf("1") + 1, -6);
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  for (const ch of data) {
    acc = (acc << 5) | BECH32_CHARSET.indexOf(ch);
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

// COSE_Key (CBOR map, CIP-8) -> the 32-byte Ed25519 public key (label -2, byte string). The walk accepts only small
// integer keys and values that are small integers or byte strings, and must consume every byte. Anything else: null.
export function publicKeyFromCoseKey(coseKeyHex: string): string | null {
  if (!HEX_RE.test(coseKeyHex)) return null;
  const buf = Buffer.from(coseKeyHex, "hex");
  let o = 0;
  const head = buf[o++];
  if (head === undefined || head >>> 5 !== 5 || (head & 0x1f) >= 24) return null;
  let publicKey: string | null = null;
  for (let i = 0; i < (head & 0x1f); i += 1) {
    const k = buf[o++];
    if (k === undefined || k >>> 5 > 1 || (k & 0x1f) >= 24) return null;
    const label = (k >>> 5) === 0 ? k & 0x1f : -1 - (k & 0x1f);
    const v = buf[o++];
    if (v === undefined) return null;
    const major = v >>> 5;
    let ai = v & 0x1f;
    if (major <= 1) {
      if (ai >= 24) return null;
    } else if (major === 2) {
      if (ai === 24) ai = buf[o++] ?? -1;
      else if (ai >= 24) return null;
      if (ai < 0 || o + ai > buf.length) return null;
      if (label === -2) {
        if (publicKey !== null || ai !== 32) return null;
        publicKey = buf.subarray(o, o + ai).toString("hex");
      }
      o += ai;
    } else {
      return null;
    }
  }
  return o === buf.length ? publicKey : null;
}

export async function registerWallet(
  db: Queryable,
  input: { ownerId: string; address: string; signature: string; key: string },
  now: Date = new Date(),
): Promise<RegisterWalletResult> {
  const fail = (reason: RegisterWalletFailure): RegisterWalletResult => ({ ok: false, reason });
  const { ownerId, address, signature, key } = input;

  // Key-hash testnet address only. extractTestnetPaymentKeyHash rejects script, mainnet and malformed addresses.
  const addressKeyHash = typeof address === "string" ? extractTestnetPaymentKeyHash(address) : null;
  if (addressKeyHash === null) return fail("INVALID_ADDRESS");
  if (typeof signature !== "string" || typeof key !== "string" || !HEX_RE.test(signature) || !HEX_RE.test(key)) {
    return fail("INVALID_SIGNATURE");
  }

  const open = await findOpenRegistrationChallenge(db, ownerId, now);
  if (open === null) return fail("NO_OPEN_CHALLENGE");
  const expected = registrationMessage({
    domain: REGISTRATION_DOMAIN,
    nonce: open.nonce,
    owner_id: ownerId,
    expires_at: open.expires_at.toISOString(),
  });

  // Steps 1 and 2: EdDSA, and the address in the signed header is exactly the selected address.
  const header = inspectCoseSign1ProtectedHeader(signature);
  if (header === null || header.alg !== -8 || header.addressBytes === null) return fail("INVALID_SIGNATURE");
  if (Buffer.compare(Buffer.from(header.addressBytes), Buffer.from(bech32Bytes(address))) !== 0) {
    return fail("INVALID_SIGNATURE");
  }

  // Steps 3 to 5: payload equals the challenge, Ed25519 signature over Sig_structure, and
  // Blake2b-224(public key) equals the payment credential. Passing the enterprise form of that credential to
  // checkSignature makes it compare the exact key hash.
  const publicKey = publicKeyFromCoseKey(key);
  if (publicKey === null) return fail("INVALID_SIGNATURE");
  let valid = false;
  try {
    valid = await checkSignature(expected, { key, signature }, encodeTestnetEnterpriseAddress(addressKeyHash));
  } catch {
    valid = false;
  }
  if (!valid) return fail("INVALID_SIGNATURE");

  // Step 6: mark the challenge used and store the key in one statement.
  const stored = await completeWalletRegistration(db, {
    ownerId,
    challengeId: open.id,
    now,
    address,
    publicKey,
    keyHash: addressKeyHash,
  });
  if (stored === "OK") return { ok: true, owner_address: address, payment_pubkey: publicKey, payment_key_hash: addressKeyHash };
  return fail(stored);
}

// QuoteShield AI — Supplier Ed25519 Signing Key Enrolment, Rotation & Revocation CLI (AQT4, AQT5).
// Mirrors tools/register-wallet.mjs: no public enrolment HTTP route; uses authenticated DB access directly.
//
// Usage:
//   1. node --env-file-if-exists=.env tools/enroll-supplier-key.mjs keygen <out-prefix>
//        Generates a demo Ed25519 keypair (<prefix>.pub.pem and <prefix>.key.pem); never prints the private key.
//   2. node --env-file-if-exists=.env tools/enroll-supplier-key.mjs challenge <supplier_id>
//        Issues a single-use 5-minute proof-of-possession challenge for the supplier.
//   3. node --env-file-if-exists=.env tools/enroll-supplier-key.mjs enroll <supplier_id> <challenge_id> <pub.pem> <pop_sig_hex>
//        Verifies proof-of-possession and enrols the Ed25519 public key as ACTIVE.
//   4. node --env-file-if-exists=.env tools/enroll-supplier-key.mjs rotate <supplier_id> <old_key_id> <challenge_id> <new_pub.pem> <pop_sig_hex>
//        Atomically rotates an ACTIVE key to a newly proved Ed25519 key.
//   5. node --env-file-if-exists=.env tools/enroll-supplier-key.mjs revoke <supplier_id> <key_id> <reason>
//        Irreversibly revokes a supplier signing key.

import { readFile, writeFile } from "node:fs/promises";
import pg from "pg";
import { DEMO_OWNER_ID } from "../apps/api/src/session.ts";
import {
  enrollSupplierSigningKey,
  generateSupplierEd25519KeyPair,
  issueSupplierKeyChallenge,
  revokeSupplierSigningKey,
  rotateSupplierSigningKey,
} from "../apps/api/src/quote-shield.ts";

const [command, ...args] = process.argv.slice(2);
const ownerId = (process.env.OWNER_ID ?? DEMO_OWNER_ID).toLowerCase();

function fail(message) {
  console.error(JSON.stringify({ ok: false, error: message }));
  process.exit(1);
}

if (command === "keygen") {
  const [prefix] = args;
  if (!prefix) fail("usage: enroll-supplier-key.mjs keygen <out-prefix>");
  const pair = generateSupplierEd25519KeyPair();
  await writeFile(`${prefix}.pub.pem`, pair.publicKeyPem, { encoding: "utf8", mode: 0o644 });
  await writeFile(`${prefix}.key.pem`, pair.privateKeyPem, { encoding: "utf8", mode: 0o600 });
  console.log(
    JSON.stringify({
      ok: true,
      key_id: pair.keyId,
      public_key_fingerprint: pair.fingerprint,
      public_key_path: `${prefix}.pub.pem`,
      private_key_path: `${prefix}.key.pem`,
    }),
  );
  process.exit(0);
}

if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set");
if (!["challenge", "enroll", "rotate", "revoke"].includes(command ?? "")) {
  fail("usage: enroll-supplier-key.mjs keygen | challenge | enroll | rotate | revoke");
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  if (command === "challenge") {
    const [supplierId] = args;
    if (!supplierId) fail("usage: enroll-supplier-key.mjs challenge <supplier_id>");
    const out = await issueSupplierKeyChallenge(client, { supplierId, ownerId });
    console.log(JSON.stringify({ ok: true, supplier_id: supplierId, ...out }));
  } else if (command === "enroll") {
    const [supplierId, challengeId, pubPemPath, popSig] = args;
    if (!supplierId || !challengeId || !pubPemPath || !popSig) {
      fail("usage: enroll-supplier-key.mjs enroll <supplier_id> <challenge_id> <pub.pem> <pop_sig_hex>");
    }
    const publicKeyPem = await readFile(pubPemPath, "utf8");
    const res = await enrollSupplierSigningKey(client, {
      supplierId,
      ownerId,
      challengeId,
      publicKeyPem,
      proofOfPossessionSig: popSig,
    });
    if (!res.ok) fail(res.reason);
    console.log(
      JSON.stringify({
        ok: true,
        supplier_id: res.key.supplier_id,
        key_id: res.key.key_id,
        fingerprint: res.key.public_key_fingerprint,
        status: res.key.status,
      }),
    );
  } else if (command === "rotate") {
    const [supplierId, oldKeyId, challengeId, newPubPemPath, popSig] = args;
    if (!supplierId || !oldKeyId || !challengeId || !newPubPemPath || !popSig) {
      fail("usage: enroll-supplier-key.mjs rotate <supplier_id> <old_key_id> <challenge_id> <new_pub.pem> <pop_sig_hex>");
    }
    const newPublicKeyPem = await readFile(newPubPemPath, "utf8");
    const res = await rotateSupplierSigningKey(client, {
      supplierId,
      ownerId,
      oldKeyId,
      challengeId,
      newPublicKeyPem,
      proofOfPossessionSig: popSig,
    });
    if (!res.ok) fail(res.reason);
    console.log(
      JSON.stringify({
        ok: true,
        supplier_id: res.newKey.supplier_id,
        rotated_key_id: res.rotatedKeyId,
        new_key_id: res.newKey.key_id,
        fingerprint: res.newKey.public_key_fingerprint,
      }),
    );
  } else if (command === "revoke") {
    const [supplierId, keyId, ...reasonParts] = args;
    if (!supplierId || !keyId) fail("usage: enroll-supplier-key.mjs revoke <supplier_id> <key_id> [reason]");
    const res = await revokeSupplierSigningKey(client, {
      supplierId,
      keyId,
      reason: reasonParts.join(" ") || "Revoked via CLI",
    });
    if (!res.ok) fail(res.reason);
    console.log(
      JSON.stringify({
        ok: true,
        supplier_id: res.key.supplier_id,
        key_id: res.key.key_id,
        status: res.key.status,
        revoked_at: res.key.revoked_at,
      }),
    );
  }
} finally {
  await client.end();
}

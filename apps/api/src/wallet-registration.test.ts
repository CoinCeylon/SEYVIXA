// T2.2 tests: wallet registration (Blueprint 6.5). Real Postgres, each test in a rolled-back transaction.
// Signatures come from a throwaway MeshWallet made fresh in each run (CIP-30 signData). The Lace fixture from
// T8.3d checks the COSE_Key and header parsing against a real wallet's output. No key is stored or committed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";
import { MeshWallet } from "@meshsdk/core";
import { inspectCoseSign1ProtectedHeader } from "@seyvixa/verifier/verify";
import pg from "pg";
import {
  REGISTRATION_CHALLENGE_TTL_MS,
  REGISTRATION_DOMAIN,
  bech32Bytes,
  issueRegistrationChallenge,
  publicKeyFromCoseKey,
  registerWallet,
} from "./wallet-registration.ts";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");

const NOW = new Date("2026-11-30T10:00:00.000Z");
const SCRIPT_ADDRESS = "addr_test1zrphkx6acpnf78fuvxn0mkew3l0fd058hzquvz7w36x4gten0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgsxj90mg";

type Signer = { address: string; sign: (message: string) => Promise<{ key: string; signature: string }> };

async function newSigner(): Promise<Signer> {
  const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: MeshWallet.brew() as string[] } });
  await wallet.init();
  const address = (await wallet.getUsedAddresses())[0]!;
  return { address, sign: (message) => wallet.signData(message, address) };
}

let db: InstanceType<typeof pg.Client>;
let ownerId: string;
let otherOwnerId: string;
let a: Signer;
let b: Signer;

const newOwner = async (): Promise<string> =>
  (await db.query("INSERT INTO users (name, role) VALUES ('Owner', 'owner') RETURNING id")).rows[0]!.id as string;
const userRow = async (id: string) =>
  (await db.query("SELECT owner_address, payment_pubkey, payment_key_hash FROM users WHERE id = $1", [id])).rows[0]!;

beforeEach(async () => {
  db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  await db.query("BEGIN");
  ownerId = await newOwner();
  otherOwnerId = await newOwner();
  a = await newSigner();
  b = await newSigner();
});

afterEach(async () => {
  await db.query("ROLLBACK");
  await db.end();
});

describe("registerWallet", () => {
  test("a real signData signature registers the wallet; key hash and key come from the signature", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const result = await registerWallet(db, { ownerId, address: a.address, ...(await a.sign(message)) }, NOW);
    assert.equal(result.ok, true);
    const row = await userRow(ownerId);
    assert.equal(row.owner_address, a.address);
    assert.match(row.payment_pubkey as string, /^[0-9a-f]{64}$/);
    assert.match(row.payment_key_hash as string, /^[0-9a-f]{56}$/);
    // The payment credential inside the address is the key hash that was stored.
    assert.equal(Buffer.from(bech32Bytes(a.address)).subarray(1, 29).toString("hex"), row.payment_key_hash);
    const used = await db.query("SELECT used_at FROM challenges WHERE owner_id = $1", [ownerId]);
    assert.notEqual(used.rows[0]!.used_at, null);
    const audit = await db.query("SELECT 1 FROM policy_events WHERE action = 'WALLET_REGISTER' AND resource = $1", [`users/${ownerId}`]);
    assert.equal(audit.rows.length, 1);
  });

  test("the challenge text is the canonical domain-tagged message", async () => {
    const view = await issueRegistrationChallenge(db, ownerId, NOW);
    assert.equal(view.challenge.domain, REGISTRATION_DOMAIN);
    assert.equal(view.challenge.owner_id, ownerId);
    assert.equal(view.challenge.expires_at, new Date(NOW.getTime() + REGISTRATION_CHALLENGE_TTL_MS).toISOString());
    assert.equal(
      view.message,
      `{"domain":"seyvixa-register-v1","expires_at":"${view.challenge.expires_at}","nonce":"${view.challenge.nonce}","owner_id":"${ownerId}"}`,
    );
  });

  test("a reused challenge is rejected", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const signed = await a.sign(message);
    assert.equal((await registerWallet(db, { ownerId, address: a.address, ...signed }, NOW)).ok, true);
    await db.query("UPDATE users SET owner_address = NULL, payment_pubkey = NULL, payment_key_hash = NULL WHERE id = $1", [ownerId]);
    assert.deepEqual(await registerWallet(db, { ownerId, address: a.address, ...signed }, NOW), { ok: false, reason: "NO_OPEN_CHALLENGE" });
    assert.equal((await userRow(ownerId)).payment_key_hash, null);
  });

  test("an expired challenge is rejected", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const later = new Date(NOW.getTime() + REGISTRATION_CHALLENGE_TTL_MS + 1000);
    assert.deepEqual(await registerWallet(db, { ownerId, address: a.address, ...(await a.sign(message)) }, later), { ok: false, reason: "NO_OPEN_CHALLENGE" });
  });

  test("another owner's challenge cannot be used", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const result = await registerWallet(db, { ownerId: otherOwnerId, address: a.address, ...(await a.sign(message)) }, NOW);
    assert.deepEqual(result, { ok: false, reason: "NO_OPEN_CHALLENGE" });
    assert.equal((await userRow(otherOwnerId)).payment_key_hash, null);
  });

  test("a script address, a bad string and a non-string are rejected", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const signed = await a.sign(message);
    for (const address of [SCRIPT_ADDRESS, "not-an-address", "", a.address.toUpperCase().slice(0, 20), 7 as unknown as string]) {
      assert.deepEqual(await registerWallet(db, { ownerId, address, ...signed }, NOW), { ok: false, reason: "INVALID_ADDRESS" });
    }
  });

  test("a signature made for a different address is rejected, and the challenge stays open", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const result = await registerWallet(db, { ownerId, address: b.address, ...(await a.sign(message)) }, NOW);
    assert.deepEqual(result, { ok: false, reason: "INVALID_SIGNATURE" });
    const used = await db.query("SELECT used_at FROM challenges WHERE owner_id = $1", [ownerId]);
    assert.equal(used.rows[0]!.used_at, null);
  });

  test("a COSE_Key from another wallet is rejected", async () => {
    const { message } = await issueRegistrationChallenge(db, ownerId, NOW);
    const signed = await a.sign(message);
    const other = await b.sign(message);
    assert.deepEqual(await registerWallet(db, { ownerId, address: a.address, signature: signed.signature, key: other.key }, NOW), { ok: false, reason: "INVALID_SIGNATURE" });
  });

  test("a signature over a changed payload is rejected", async () => {
    const view = await issueRegistrationChallenge(db, ownerId, NOW);
    const changed = view.message.replace(view.challenge.nonce, "x".repeat(view.challenge.nonce.length));
    const approvalDomain = view.message.replace(REGISTRATION_DOMAIN, "seyvixa-approval-v1");
    for (const text of [changed, approvalDomain, "hello"]) {
      const result = await registerWallet(db, { ownerId, address: a.address, ...(await a.sign(text)) }, NOW);
      assert.deepEqual(result, { ok: false, reason: "INVALID_SIGNATURE" }, text);
    }
  });

  test("malformed signature and key are rejected", async () => {
    await issueRegistrationChallenge(db, ownerId, NOW);
    for (const [signature, key] of [["", ""], ["zz", "zz"], ["84", "a1"], ["8458", "a50101"]]) {
      assert.deepEqual(await registerWallet(db, { ownerId, address: a.address, signature: signature!, key: key! }, NOW), { ok: false, reason: "INVALID_SIGNATURE" });
    }
  });

  test("an owner that already has a wallet cannot register another; the new challenge stays open", async () => {
    const first = await issueRegistrationChallenge(db, ownerId, NOW);
    assert.equal((await registerWallet(db, { ownerId, address: a.address, ...(await a.sign(first.message)) }, NOW)).ok, true);
    const second = await issueRegistrationChallenge(db, ownerId, NOW);
    const result = await registerWallet(db, { ownerId, address: b.address, ...(await b.sign(second.message)) }, NOW);
    assert.deepEqual(result, { ok: false, reason: "ALREADY_REGISTERED" });
    assert.equal((await userRow(ownerId)).owner_address, a.address);
    const open = await db.query("SELECT count(*)::int AS n FROM challenges WHERE owner_id = $1 AND used_at IS NULL", [ownerId]);
    assert.equal(open.rows[0]!.n, 1);
  });
});

describe("COSE parsing against a real Lace signature", () => {
  const fixture: Record<string, string> = JSON.parse(readFileSync(new URL("../../../tools/verifier/fixtures/real-cip30-lace-approval.json", import.meta.url), "utf8"));

  test("the public key and the signed header address match the fixture's address", () => {
    assert.match(publicKeyFromCoseKey(fixture.key) ?? "", /^[0-9a-f]{64}$/);
    const header = inspectCoseSign1ProtectedHeader(fixture.signature);
    assert.equal(header?.alg, -8);
    assert.equal(Buffer.from(header!.addressBytes!).toString("hex"), Buffer.from(bech32Bytes(fixture.address)).toString("hex"));
  });

  test("publicKeyFromCoseKey refuses trailing bytes, a short key and a wrong label", () => {
    assert.equal(publicKeyFromCoseKey(`${fixture.key}00`), null);
    assert.equal(publicKeyFromCoseKey(fixture.key.replace("0327200621582028", "0327200621581f")), null);
    assert.equal(publicKeyFromCoseKey(fixture.key.replace("0621", "0620")), null);
    assert.equal(publicKeyFromCoseKey("zz"), null);
  });
});

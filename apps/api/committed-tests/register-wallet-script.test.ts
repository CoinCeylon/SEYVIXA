// B5 tests: tools/register-wallet.mjs, the one-time wallet setup (T2.2 option A, no route). The script runs as a
// real child process against the real database, so this test commits rows under a unique owner and removes them at
// the end. A throwaway wallet signs the challenge. The real Lace Preprod signature is a manual step for Abdul (see
// the card); until it is stored as a fixture, only the throwaway wallet is proven here.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { after, before, describe, test } from "node:test";
import pg from "pg";
import { newWallet } from "../test-support/chain-helpers.ts";

const run = promisify(execFile);
const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is not set. Copy .env.example to .env and start the database.");
const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "tools", "register-wallet.mjs");

let pool: InstanceType<typeof pg.Pool>;
let ownerId: string;
let dir: string;

const exec = async (args: string[]): Promise<{ code: number; out: Record<string, unknown> }> => {
  try {
    const { stdout } = await run(process.execPath, [script, ...args], { env: { ...process.env, DATABASE_URL: databaseUrl, OWNER_ID: ownerId } });
    return { code: 0, out: JSON.parse(stdout) as Record<string, unknown> };
  } catch (error) {
    const failed = error as { code?: number; stderr?: string };
    return { code: failed.code ?? 1, out: JSON.parse(failed.stderr ?? "{}") as Record<string, unknown> };
  }
};
const challenge = async (): Promise<string> => {
  const result = await exec(["challenge"]);
  assert.equal(result.code, 0, JSON.stringify(result.out));
  return result.out.message as string;
};
const signedFile = async (name: string, content: object): Promise<string> => {
  const file = path.join(dir, name);
  await writeFile(file, JSON.stringify(content));
  return file;
};

before(async () => {
  pool = new pg.Pool({ connectionString: databaseUrl });
  ownerId = (await pool.query("INSERT INTO users (name, role) VALUES ('Script Owner', 'owner') RETURNING id")).rows[0]!.id as string;
  dir = await mkdtemp(path.join(tmpdir(), "register-wallet-"));
});

after(async () => {
  await pool.query("DELETE FROM challenges WHERE owner_id = $1", [ownerId]);
  await pool.query("DELETE FROM policy_events WHERE action = 'WALLET_REGISTER' AND resource LIKE $1", [`%${ownerId}%`]);
  await pool.query("DELETE FROM users WHERE id = $1", [ownerId]);
  await pool.end();
  await rm(dir, { recursive: true, force: true });
});

describe("tools/register-wallet.mjs", () => {
  test("a wrong-address signature is refused and nothing is stored; the right one registers; a second registration never overwrites", async () => {
    const owner = await newWallet();
    const other = await newWallet();
    const message = await challenge();
    const signed = await owner.wallet.signData(message, owner.address);

    // A signature made by the right wallet, but claimed for another wallet's address.
    const wrong = await exec(["register", await signedFile("wrong.json", { address: other.address, ...signed })]);
    assert.equal(wrong.code, 1);
    assert.equal(wrong.out.ok, false);
    assert.equal((await pool.query("SELECT payment_key_hash FROM users WHERE id = $1", [ownerId])).rows[0]!.payment_key_hash, null);

    // The refused attempt did not burn the challenge: the right signature still works.
    const good = await exec(["register", await signedFile("good.json", { address: owner.address, ...signed })]);
    assert.equal(good.code, 0, JSON.stringify(good.out));
    assert.equal(good.out.ok, true);
    const stored = (await pool.query("SELECT owner_address, payment_key_hash FROM users WHERE id = $1", [ownerId])).rows[0]!;
    assert.equal(stored.owner_address, owner.address);
    assert.match(stored.payment_key_hash as string, /^[0-9a-f]{56}$/);

    // One wallet per owner: both commands now refuse and the stored wallet is unchanged.
    const again = await exec(["challenge"]);
    assert.equal(again.code, 1);
    assert.match(again.out.error as string, /already has a registered wallet/);
    const second = await exec(["register", await signedFile("second.json", { address: other.address, ...(await other.wallet.signData(message, other.address)) })]);
    assert.equal(second.code, 1);
    assert.equal((await pool.query("SELECT owner_address FROM users WHERE id = $1", [ownerId])).rows[0]!.owner_address, owner.address);
  });

  test("bad input is refused: missing file, a file that is not the expected JSON, an unknown command, an unknown owner", async () => {
    assert.equal((await exec(["register", path.join(dir, "missing.json")])).code, 1);
    assert.equal((await exec(["register", await signedFile("bad.json", { address: 1 })])).code, 1);
    assert.equal((await exec(["delete"])).code, 1);
    const unknownOwner = await run(process.execPath, [script, "challenge"], { env: { ...process.env, OWNER_ID: "00000000-0000-4000-8000-00000000dead" } }).catch((e: { code?: number }) => e);
    assert.equal((unknownOwner as { code?: number }).code, 1);
  });
});

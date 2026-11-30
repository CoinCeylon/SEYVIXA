// B5 (bundle BB), T2.2 option A: the one-time wallet registration for the demo owner. There is no registration route
// (Blueprint 7), so this setup script calls the library path directly. It never overwrites: one wallet per owner.
//
//   1. node --env-file-if-exists=.env tools/register-wallet.mjs challenge
//        Prints the challenge message (public). It is single-use and valid for 5 minutes.
//   2. Sign that exact message in Lace on Preprod with CIP-30 signData (apps/web/lib/wallet signMessage) and save the
//      result as a JSON file: {"address": "addr_test1...", "signature": "<hex>", "key": "<hex>"}.
//   3. node --env-file-if-exists=.env tools/register-wallet.mjs register signed.json
//        Checks the signature, stores the address and the public key, and prints the result.
//
// The owner is the seeded demo owner (DEMO_OWNER_ID) unless OWNER_ID is set. Needs DATABASE_URL. Test networks only:
// a mainnet or script address is refused. No key or seed phrase is read or printed.
import { readFile } from "node:fs/promises";
import pg from "pg";
import { issueRegistrationChallenge, registerWallet } from "../apps/api/src/wallet-registration.ts";
import { DEMO_OWNER_ID } from "../apps/api/src/session.ts";

const [command, file] = process.argv.slice(2);
const ownerId = (process.env.OWNER_ID ?? DEMO_OWNER_ID).toLowerCase();

function fail(message) {
  console.error(JSON.stringify({ ok: false, error: message }));
  process.exit(1);
}

if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set");
if (command !== "challenge" && command !== "register") {
  fail("usage: register-wallet.mjs challenge | register <signed.json>");
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const owner = await client.query("SELECT payment_key_hash FROM users WHERE id = $1 AND role = 'owner'", [ownerId]);
  if (owner.rows.length === 0) fail("owner not found (is the database seeded?)");
  if (owner.rows[0].payment_key_hash !== null) fail("this owner already has a registered wallet; nothing was changed");

  if (command === "challenge") {
    const { challenge, message } = await issueRegistrationChallenge(client, ownerId);
    console.log(JSON.stringify({ ok: true, owner_id: ownerId, expires_at: challenge.expires_at, message }));
  } else {
    if (file === undefined) fail("usage: register-wallet.mjs register <signed.json>");
    let signed;
    try {
      signed = JSON.parse(await readFile(file, "utf8"));
    } catch {
      fail("could not read the signed file as JSON");
    }
    const { address, signature, key } = signed ?? {};
    if (typeof address !== "string" || typeof signature !== "string" || typeof key !== "string") {
      fail('the signed file must be {"address", "signature", "key"}');
    }
    const result = await registerWallet(client, { ownerId, address, signature, key });
    if (!result.ok) fail(result.reason);
    console.log(JSON.stringify({ ok: true, owner_id: ownerId, address }));
  }
} finally {
  await client.end();
}

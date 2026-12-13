import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { createFirebaseTokenVerifier, FirebaseAuthError } from "./firebase-auth.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, key = privateKey): string {
  const h = Buffer.from(JSON.stringify(header)).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${h}.${p}`);
  signer.end();
  const s = signer.sign(key).toString("base64url");
  return `${h}.${p}.${s}`;
}

const fixedNow = () => new Date("2026-12-12T12:00:00Z");
const nowSec = Math.floor(fixedNow().getTime() / 1000);

test("verifies a valid Firebase RS256 ID token", async () => {
  const verify = createFirebaseTokenVerifier({
    projectId: "seyvixa",
    now: fixedNow,
    fetchCerts: async () => ({ certs: { "kid-1": publicKey }, maxAgeSeconds: 3600 }),
  });

  const token = signJwt(
    { alg: "RS256", kid: "kid-1", typ: "JWT" },
    {
      aud: "seyvixa",
      iss: "https://securetoken.google.com/seyvixa",
      sub: "firebase-uid-123",
      email: "owner@seyvixa.lk",
      name: "Demo Owner",
      iat: nowSec - 60,
      exp: nowSec + 3600,
      firebase: { sign_in_provider: "google.com" },
    },
  );

  const user = await verify(token);
  assert.deepEqual(user, {
    uid: "firebase-uid-123",
    email: "owner@seyvixa.lk",
    name: "Demo Owner",
    provider: "google.com",
  });
});

test("rejects expired or wrong-project Firebase ID tokens", async () => {
  const verify = createFirebaseTokenVerifier({
    projectId: "seyvixa",
    now: fixedNow,
    fetchCerts: async () => ({ certs: { "kid-1": publicKey }, maxAgeSeconds: 3600 }),
  });

  const expired = signJwt(
    { alg: "RS256", kid: "kid-1" },
    {
      aud: "seyvixa",
      iss: "https://securetoken.google.com/seyvixa",
      sub: "u1",
      iat: nowSec - 7200,
      exp: nowSec - 10,
    },
  );
  await assert.rejects(() => verify(expired), (err: unknown) => err instanceof FirebaseAuthError && err.code === "EXPIRED_TOKEN");

  const wrongAud = signJwt(
    { alg: "RS256", kid: "kid-1" },
    {
      aud: "other-project",
      iss: "https://securetoken.google.com/other-project",
      sub: "u1",
      iat: nowSec - 10,
      exp: nowSec + 3600,
    },
  );
  await assert.rejects(() => verify(wrongAud), (err: unknown) => err instanceof FirebaseAuthError && err.code === "INVALID_TOKEN");
});

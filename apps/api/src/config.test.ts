// B2 tests: start-up refuses a missing or placeholder value and never prints the value (Blueprint 6.2, 9).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadApiConfig, type Env } from "./config.ts";

const good: Env = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  DEMO_OWNER_LOGIN: "owner-login-test",
  DEMO_OWNER_PASSWORD: "a-long-test-password",
  GRANT_INTEGRITY_KEY: "k".repeat(40),
  CONNECTOR_GATEWAY_CREDENTIAL: "c".repeat(40),
  CONNECTOR_URL: "http://connectors:4100",
  ESCROW_AMOUNT_TADA: "5.000000",
  CARDANO_NETWORK: "preprod",
  BLOCKFROST_PROJECT_ID: "preprodTestProjectIdNotReal",
};

describe("loadApiConfig", () => {
  test("a complete environment loads, derives the escrow script address, and defaults to loopback", () => {
    const config = loadApiConfig(good);
    assert.match(config.escrow.scriptAddress, /^addr_test1/);
    assert.equal(config.escrow.amountTada, "5.000000");
    assert.equal(config.host, "127.0.0.1");
    assert.equal(config.port, 4000);
    assert.equal(config.chain.confirmationDepth, 3);
  });

  test("each required value is refused when missing, empty or a placeholder, and the error never contains the value", () => {
    const secrets = ["GRANT_INTEGRITY_KEY", "CONNECTOR_GATEWAY_CREDENTIAL"];
    for (const name of Object.keys(good)) {
      for (const bad of name.startsWith("DEMO_") ? [undefined, ""] : [undefined, "", "   "]) {
        assert.throws(() => loadApiConfig({ ...good, [name]: bad }), new RegExp(name === "CARDANO_NETWORK" ? "preprod" : name), `${name} ${String(bad)}`);
      }
    }
    for (const name of secrets) {
      for (const bad of ["REPLACE_ME_with_a_generated_token", "replace_me_" + "x".repeat(40), "fake-" + "x".repeat(40), "short"]) {
        assert.throws(() => loadApiConfig({ ...good, [name]: bad }), (error: Error) => error.message.includes(name) && !error.message.includes(bad), `${name} ${bad}`);
      }
    }
    assert.throws(() => loadApiConfig({ ...good, DEMO_OWNER_PASSWORD: "REPLACE_ME_demo_owner_password" }), /DEMO_OWNER_PASSWORD/);
    assert.throws(() => loadApiConfig({ ...good, BLOCKFROST_PROJECT_ID: "fake-blockfrost-id" }), /BLOCKFROST_PROJECT_ID/);
  });

  test("the escrow amount must be a 6-decimal test-ADA amount, the network must be preprod, the port must be valid", () => {
    for (const bad of ["5", "5.00", "0.000000", "-1.000000"]) {
      assert.throws(() => loadApiConfig({ ...good, ESCROW_AMOUNT_TADA: bad }), /ESCROW_AMOUNT_TADA/, bad);
    }
    assert.throws(() => loadApiConfig({ ...good, CARDANO_NETWORK: "mainnet" }), /preprod/);
    assert.throws(() => loadApiConfig({ ...good, API_PORT: "70000" }), /API_PORT/);
    assert.equal(loadApiConfig({ ...good, API_PORT: "4100", API_HOST: "0.0.0.0" }).host, "0.0.0.0");
  });

  test("the session cookie is Secure unless SESSION_COOKIE_SECURE is exactly false", () => {
    assert.equal(loadApiConfig(good).secureCookie, true);
    assert.equal(loadApiConfig({ ...good, SESSION_COOKIE_SECURE: "true" }).secureCookie, true);
    assert.equal(loadApiConfig({ ...good, SESSION_COOKIE_SECURE: "false" }).secureCookie, false);
    for (const bad of ["0", "no", "False", "off"]) {
      assert.throws(() => loadApiConfig({ ...good, SESSION_COOKIE_SECURE: bad }), /SESSION_COOKIE_SECURE/, bad);
    }
  });
});

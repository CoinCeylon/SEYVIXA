// B2 (bundle BB): the API start-up configuration. Every value comes from the environment (.env), never from the
// repository. A missing value, a placeholder (REPLACE_ME, or fake- for keys) or a too-short secret stops start-up
// with an error that names the variable and never prints its value. Test networks only (Cardano Preprod).
import { serializePlutusScript } from "@meshsdk/core";
import { loadChainConfig, loadEscrowValidatorCbor, type ChainConfig } from "@seyvixa/chain";
import { payloadTadaAmountSchema } from "@seyvixa/shared";
import type { EscrowConfig } from "./actions.ts";
import { ownerLoginFromEnv, type OwnerLogin } from "./session.ts";

export type Env = Record<string, string | undefined>;

export type ApiConfig = {
  databaseUrl: string;
  ownerLogin: OwnerLogin;
  integrityKey: string;
  // The gateway is the only holder of the connector credential (Blueprint 6.2, "No bypass").
  connectorUrl: string;
  connectorCredential: string;
  escrow: EscrowConfig;
  chain: ChainConfig;
  host: string;
  port: number;
  // Secure flag on the session cookie. True unless SESSION_COOKIE_SECURE=false (local HTTP loopback only).
  secureCookie: boolean;
};

const MIN_SECRET_LENGTH = 32;
const isPlaceholder = (value: string): boolean => /^(replace_me|fake-)/i.test(value);

function required(env: Env, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") throw new Error(`${name} is not set (see .env.example)`);
  return value.trim();
}

function secret(env: Env, name: string): string {
  const value = required(env, name);
  if (isPlaceholder(value)) throw new Error(`${name} is still a placeholder; set your own value in .env`);
  if (value.length < MIN_SECRET_LENGTH) throw new Error(`${name} must be at least ${MIN_SECRET_LENGTH} characters`);
  return value;
}

export function loadApiConfig(env: Env): ApiConfig {
  const databaseUrl = required(env, "DATABASE_URL");
  const ownerLogin = ownerLoginFromEnv(env);
  const integrityKey = secret(env, "GRANT_INTEGRITY_KEY");
  const connectorCredential = secret(env, "CONNECTOR_GATEWAY_CREDENTIAL");
  const connectorUrl = required(env, "CONNECTOR_URL");

  // The fixed demo escrow amount: a test-ADA amount with exactly 6 decimals, not converted from LKR (Blueprint 6.5).
  const amountTada = required(env, "ESCROW_AMOUNT_TADA");
  if (!payloadTadaAmountSchema.safeParse(amountTada).success) {
    throw new Error("ESCROW_AMOUNT_TADA must be a test-ADA amount with exactly 6 decimals, for example 5.000000");
  }

  // Throws ChainConfigError for a wrong network, a placeholder project id or a bad CONFIRMATION_DEPTH.
  const chain = loadChainConfig(env);

  // The escrow script address is derived from the compiled validator, so it cannot be mistyped in .env.
  const scriptAddress = serializePlutusScript({ code: loadEscrowValidatorCbor(), version: "V3" }, undefined, 0).address;

  const portRaw = env.API_PORT?.trim() ?? "";
  const port = portRaw === "" ? 4000 : Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("API_PORT must be a port number");
  // Local runs listen on the loopback address only. The compose service sets API_HOST=0.0.0.0 inside its container.
  const host = env.API_HOST?.trim() || "127.0.0.1";

  // Browsers drop a Secure cookie sent over plain HTTP, so the compose stack on http://127.0.0.1 needs it off.
  // Only the exact words true and false are accepted, and unset means true.
  const secureRaw = env.SESSION_COOKIE_SECURE?.trim() ?? "";
  if (secureRaw !== "" && secureRaw !== "true" && secureRaw !== "false") throw new Error("SESSION_COOKIE_SECURE must be true or false");
  const secureCookie = secureRaw !== "false";

  return {
    databaseUrl,
    ownerLogin,
    integrityKey,
    connectorUrl,
    connectorCredential,
    escrow: { scriptAddress, amountTada },
    chain,
    host,
    port,
    secureCookie,
  };
}

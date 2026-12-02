// T0.4b (Blueprint Sections 3, 6.1, 6.6, 8; decisions D2, D7, D20, D30):
// Idempotent demo data seed script from docs/SEED_SPEC.md.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  agentGrantSchema,
  agentSchema,
  agentStatusSchema,
  computeGrantIntegrityTag,
  procurementSchema,
  sha256Hex,
  supplierQuoteSchema,
  supplierSchema,
  userSchema,
  type Agent,
  type AgentGrant,
  type GrantWithoutTag,
  type Procurement,
  type Supplier,
  type SupplierQuote,
  type User,
} from "@seyvixa/shared";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const quotesDir = path.join(rootDir, "services", "connectors", "data", "quotes");

function requireEnv(name: string): string {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
  return value;
}

function requireAgentCredential(name: string): string {
  const value = requireEnv(name);
  if (value.startsWith("REPLACE_ME") || value.length < 32) {
    console.error(
      `Invalid environment variable ${name}: must be at least 32 characters and not start with REPLACE_ME`,
    );
    process.exit(1);
  }
  return value;
}

const databaseUrl = requireEnv("DATABASE_URL");
const procurementAgentCred = requireAgentCredential("PROCUREMENT_AGENT_CREDENTIAL");
const financeAgentCred = requireAgentCredential("FINANCE_AGENT_CREDENTIAL");
const grantIntegrityKey = requireEnv("GRANT_INTEGRITY_KEY");

const OWNER_ID = "10000000-0000-4000-8000-000000000001";
const PROCUREMENT_AGENT_ID = "20000000-0000-4000-8000-000000000001";
const FINANCE_AGENT_ID = "20000000-0000-4000-8000-000000000002";
const PROCUREMENT_ID = "40000000-0000-4000-8000-000000000001";
const SUPPLIER_A_ID = "50000000-0000-4000-8000-00000000000a";
const SUPPLIER_B_ID = "50000000-0000-4000-8000-00000000000b";
const SUPPLIER_C_ID = "50000000-0000-4000-8000-00000000000c";

async function readQuoteJson(filename: string) {
  const raw = await readFile(path.join(quotesDir, filename), "utf8");
  return JSON.parse(raw);
}

const users: User[] = [
  userSchema.parse({
    id: OWNER_ID,
    name: "Demo Hotel Owner",
    role: "owner",
    owner_address: null,
    payment_pubkey: null,
    payment_key_hash: null,
  }),
];

// D31: the policy check treats any status other than ACTIVE as inactive, so a lowercase value denies every agent action.
// Parsing through the enum makes a wrong spelling fail here instead of at the first agent call.
const ACTIVE = agentStatusSchema.parse("ACTIVE");

const agents: Agent[] = [
  agentSchema.parse({
    id: PROCUREMENT_AGENT_ID,
    name: "Procurement Agent",
    status: ACTIVE,
    credential_hash: sha256Hex(procurementAgentCred),
  }),
  agentSchema.parse({
    id: FINANCE_AGENT_ID,
    name: "Finance Agent",
    status: ACTIVE,
    credential_hash: sha256Hex(financeAgentCred),
  }),
];

const suppliers: Supplier[] = [
  supplierSchema.parse({ id: SUPPLIER_A_ID, name: "Supplier A" }),
  supplierSchema.parse({ id: SUPPLIER_B_ID, name: "Supplier B" }),
  supplierSchema.parse({ id: SUPPLIER_C_ID, name: "Supplier C" }),
];

const procurements: Procurement[] = [
  procurementSchema.parse({
    id: PROCUREMENT_ID,
    owner_id: OWNER_ID,
    description: "Buy 100 guest kits for the hotel. Deliver by 2026-12-05.",
    budget: "120000.00",
    status: "open",
  }),
];

const grantBaseList: GrantWithoutTag[] = [
  {
    id: "30000000-0000-4000-8000-000000000001",
    agent_id: PROCUREMENT_AGENT_ID,
    owner_id: OWNER_ID,
    scopes: [
      "supplier:search",
      "quote:read",
      "file:read",
      "proposal:prepare",
      "resource:suppliers/*",
      "resource:quotes/*",
    ],
    spend_limit: "120000.00",
    expires_at: "2026-12-31T23:59:59.000Z",
    revoked_at: null,
    issuer: "seyvixa-seed",
  },
  {
    id: "30000000-0000-4000-8000-000000000002",
    agent_id: FINANCE_AGENT_ID,
    owner_id: OWNER_ID,
    scopes: ["budget:read", "budget:check", "budget:reserve", "resource:budget/*"],
    spend_limit: "120000.00",
    expires_at: "2026-12-31T23:59:59.000Z",
    revoked_at: null,
    issuer: "seyvixa-seed",
  },
];

const agentGrants: AgentGrant[] = grantBaseList.map((grant) =>
  agentGrantSchema.parse({
    ...grant,
    integrity_tag: computeGrantIntegrityTag(grant, grantIntegrityKey),
  }),
);

const supplierQuotes: SupplierQuote[] = [
  supplierQuoteSchema.parse({
    id: "60000000-0000-4000-8000-00000000000a",
    procurement_id: PROCUREMENT_ID,
    supplier_id: SUPPLIER_A_ID,
    amount: "70000.00",
    quote_data: await readQuoteJson("supplier-a.json"),
  }),
  supplierQuoteSchema.parse({
    id: "60000000-0000-4000-8000-00000000000b",
    procurement_id: PROCUREMENT_ID,
    supplier_id: SUPPLIER_B_ID,
    amount: "62000.00",
    quote_data: await readQuoteJson("supplier-b.json"),
  }),
  supplierQuoteSchema.parse({
    id: "60000000-0000-4000-8000-00000000000c",
    procurement_id: PROCUREMENT_ID,
    supplier_id: SUPPLIER_C_ID,
    amount: "78000.00",
    quote_data: await readQuoteJson("supplier-c.json"),
  }),
];

const client = new pg.Client({ connectionString: databaseUrl });

try {
  await client.connect();
  await client.query("BEGIN");

  for (const u of users) {
    await client.query(
      `INSERT INTO users (id, name, role, owner_address, payment_pubkey, payment_key_hash)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         role = EXCLUDED.role,
         owner_address = EXCLUDED.owner_address,
         payment_pubkey = EXCLUDED.payment_pubkey,
         payment_key_hash = EXCLUDED.payment_key_hash`,
      [u.id, u.name, u.role, u.owner_address, u.payment_pubkey, u.payment_key_hash],
    );
  }

  for (const a of agents) {
    await client.query(
      `INSERT INTO agents (id, name, status, credential_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         status = EXCLUDED.status,
         credential_hash = EXCLUDED.credential_hash`,
      [a.id, a.name, a.status, a.credential_hash],
    );
  }

  for (const s of suppliers) {
    await client.query(
      `INSERT INTO suppliers (id, name)
       VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name`,
      [s.id, s.name],
    );
  }

  for (const p of procurements) {
    await client.query(
      `INSERT INTO procurements (id, owner_id, description, budget, status)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         owner_id = EXCLUDED.owner_id,
         description = EXCLUDED.description,
         budget = EXCLUDED.budget,
         status = EXCLUDED.status`,
      [p.id, p.owner_id, p.description, p.budget, p.status],
    );
  }

  for (const g of agentGrants) {
    await client.query(
      `INSERT INTO agent_grants (id, agent_id, owner_id, scopes, spend_limit, expires_at, revoked_at, issuer, integrity_tag)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         agent_id = EXCLUDED.agent_id,
         owner_id = EXCLUDED.owner_id,
         scopes = EXCLUDED.scopes,
         spend_limit = EXCLUDED.spend_limit,
         expires_at = EXCLUDED.expires_at,
         revoked_at = EXCLUDED.revoked_at,
         issuer = EXCLUDED.issuer,
         integrity_tag = EXCLUDED.integrity_tag`,
      [
        g.id,
        g.agent_id,
        g.owner_id,
        g.scopes,
        g.spend_limit,
        g.expires_at,
        g.revoked_at,
        g.issuer,
        g.integrity_tag,
      ],
    );
  }

  for (const q of supplierQuotes) {
    await client.query(
      `INSERT INTO supplier_quotes (id, procurement_id, supplier_id, amount, quote_data)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         procurement_id = EXCLUDED.procurement_id,
         supplier_id = EXCLUDED.supplier_id,
         amount = EXCLUDED.amount,
         quote_data = EXCLUDED.quote_data`,
      [q.id, q.procurement_id, q.supplier_id, q.amount, JSON.stringify(q.quote_data)],
    );
  }

  await client.query("COMMIT");

  const tables = [
    "users",
    "agents",
    "agent_grants",
    "suppliers",
    "procurements",
    "supplier_quotes",
  ];
  for (const table of tables) {
    const { rows } = await client.query(`SELECT count(*)::int AS count FROM ${table}`);
    console.log(`${table}: ${rows[0].count}`);
  }
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(`seed failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

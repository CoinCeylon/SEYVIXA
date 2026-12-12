// Render startup launcher for seyvixa-api:
// 1. Ensures private 0700 nonce directory for D42 confirmation store
// 2. Links pg/@seyvixa into /app/node_modules if Docker filtered install placed them under apps/api
// 3. Applies idempotent SQL migrations (scripts/migrate.mjs)
// 4. Seeds demo data ONLY when users table is empty (never overwrites registered wallets)
// 5. Starts Policy Gateway API (apps/api/src/main.ts)
import { mkdirSync, symlinkSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const nonceDir = process.env.CONFIRMATION_NONCE_DIR || "/tmp/seyvixa-nonces";
mkdirSync(nonceDir, { recursive: true, mode: 0o700 });

for (const pkg of ["pg", "@seyvixa"]) {
  const src = `/app/apps/api/node_modules/${pkg}`;
  const dst = `/app/node_modules/${pkg}`;
  if (existsSync(src) && !existsSync(dst)) {
    try {
      symlinkSync(src, dst, "dir");
    } catch {
      // Ignore if already linked
    }
  }
}

execFileSync(process.execPath, ["/app/scripts/migrate.mjs"], { stdio: "inherit", cwd: "/app" });

const { default: pg } = await import("pg");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
let userCount = 0;
try {
  const res = await client.query("SELECT count(*)::int AS n FROM users");
  userCount = res.rows[0]?.n ?? 0;
} finally {
  await client.end();
}

if (userCount === 0) {
  console.log("[render-start-api] Empty users table detected — running initial pnpm seed...");
  execFileSync(process.execPath, ["/app/scripts/seed.ts"], { stdio: "inherit", cwd: "/app" });
} else {
  console.log(`[render-start-api] Database already initialized (${userCount} user(s)) — skipping seed.`);
}

process.chdir("/app/apps/api");
await import("/app/apps/api/src/main.ts");

# Docker & `.dockerignore` Secret-Exclusion Audit (D63 / D70)

- **Date:** 2026-12-11
- **Branch / Base Commit:** `chore/pending-tasks-closeout` (from `development` `f9eb566`)
- **Status:** **BLOCKED — Docker Desktop registry DNS unavailable on this host** (static `.dockerignore` and `docker compose config` checks passed; live image build requires registry access for `node:26.13.1-alpine`).

## Observed Checks

1. **`docker --version` / `docker compose version`:** `Docker version 29.7.2`, `Docker Compose version v5.3.1`.
2. **`docker compose config --quiet`:** Exit code `0` (Compose configuration is valid).
3. **`node scripts/check-dockerignore.mjs`:** Verifies `.dockerignore` excludes `**/.env`, `**/.env.*`, `keys/*` (with `!keys/receipt-signing-public.json` exception per D70), `**/*.skey`, `**/*.key`, `**/*.pem`, and `**/mnemonic*`.
4. **Live image build attempt (`docker build -t seyvixa-closeout-audit .` with temporary nested `apps/api/.env.local` canary):**
   - Failed at base image pull (`Dockerfile:4 FROM node:26.13.1-alpine`):
     `dial tcp: lookup production.cloudfront.docker.com: no such host`
   - `node:26.13.1-alpine` is not cached in the local Docker image store (`docker images` shows only `postgres:18.7-alpine`, `hello-world`, `qdrant`, `n8n`).
   - Temporary `apps/api/.env.local` canary was removed immediately in `finally`.

## Exact Commands for Abdul (on a host with Docker Hub DNS access)

```bash
# 1. Create a harmless nested canary (delete after build)
echo "DUMMY_CANARY=must_not_be_in_image" > apps/api/.env.local

# 2. Build image and remove canary
docker build -t seyvixa-audit . && rm -f apps/api/.env.local

# 3. Verify zero .env / secret files and only the public receipt key exist inside /app
docker run --rm --entrypoint sh seyvixa-audit -c 'find /app -name ".env*" 2>/dev/null'
docker run --rm --entrypoint sh seyvixa-audit -c 'ls -la /app/keys'

# 4. Run full Compose stack smoke test
docker compose up --build -d
docker compose ps
docker compose down
```

**Expected output:**
- `find /app -name ".env*"` prints at most `/app/.env.example` (never `.env` or `apps/api/.env.local`).
- `ls -la /app/keys` lists only `receipt-signing-public.json`.

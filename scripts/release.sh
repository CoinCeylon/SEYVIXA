#!/usr/bin/env bash
# SEYVIXA TrustOS — Release Gate Verification Script (D73)
# Refuses to proceed unless all automated verification gates pass.
# NEVER creates or pushes a git tag automatically; prints the exact command for Abdul.

set -euo pipefail

echo "=== SEYVIXA Release Gate Check ==="

node scripts/verify-receipt-fingerprint.mjs
node scripts/check-dockerignore.mjs
node scripts/validate-interview-evidence.mjs
node --test scripts/validate-interview-evidence.test.mjs

pnpm -r --if-present typecheck
pnpm --filter @seyvixa/shared test
pnpm --filter @seyvixa/web test
pnpm --filter @seyvixa/verifier test
pnpm --filter @seyvixa/agents test
pnpm --filter @seyvixa/connectors test

echo ""
echo "ALL AUTOMATED RELEASE GATES PASSED."
echo "Before tagging, confirm all human checklist items in docs/runbooks/demo-storyboard-and-release-checklist.md."
echo ""
echo "Command for Abdul (D73 final release tag — DO NOT run automatically):"
echo "  git tag -a v0.1.0-unihack2026 -m \"SEYVIXA TrustOS UniHack 2026 submission\" && git push origin v0.1.0-unihack2026"

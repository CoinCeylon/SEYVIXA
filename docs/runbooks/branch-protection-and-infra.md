# Infrastructure & Branch Protection Runbook (Owner: Abdul)

> **Human authority required:** Only a repository administrator (Abdul) should apply GitHub branch protection rules. Do not execute these commands from an agent session without explicit admin authorization.

## 1. GitHub Branch Protection Settings (`main` and `development`)

Apply identical protection to both `main` and `development`:
- [ ] Require a pull request before merging
- [ ] Require at least **1 approving review** (non-author, per D42 / D73)
- [ ] Dismiss stale pull request approvals when new commits are pushed
- [ ] Require status checks to pass before merging (typecheck + unit/integration CI)
- [ ] Disallow force pushes (`allow_force_pushes: false`)
- [ ] Disallow branch deletions (`allow_deletions: false`)

### Ready-to-Run `gh api` Commands (for Abdul)

```bash
for BRANCH in main development; do
  gh api \
    --method PUT \
    -H "Accept: application/vnd.github+json" \
    "/repos/CoinCeylon/SEYVIXA/branches/${BRANCH}/protection" \
    --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": []
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false,
    "required_approving_review_count": 1
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
done
```

## 2. D40 Receipt-Signing Private Key Custody Channel

`docs/DECISIONS.md` (D40) intentionally leaves `[Abdul to fill in]` blank for how `RECEIPT_SIGNING_PRIVATE_KEY` reaches the server `.env`. Neutral options for Abdul to choose and record in D40:
1. **Cloud / host secret manager** (e.g., Vault / cloud KMS / GitHub Actions environment secret injected at deploy time).
2. **Host-injected environment file** transferred out-of-band over an encrypted channel (e.g., Signal/PGP/SSH directly to the demo host, `chmod 600`, never chat or git).
3. **Age/GPG-encrypted key file** decrypted only on the target server into runtime memory/env.

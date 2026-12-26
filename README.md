# ReVISE Verify — Polyglot AST/CPG & EVM Gas Guard (GitHub Action)

Cryptographically OIDC-bound static AST/CPG architecture verification, business-logic preservation proof, and EVM deploy-gas guard for **Solidity**, **Rust**, and **Go** pull requests.

## Quickstart Workflow (`.github/workflows/revise-verify.yml`)

1. Generate a workspace-scoped `rv_live_...` API key pinned to your GitHub user or organization in `/dashboard/team`.
2. Store it in your repository or organization secrets as `REVISE_API_KEY`.

```yaml
name: ReVISE Verify — Polyglot AST/CPG & EVM Gas Guard

on:
  pull_request:
    branches: [main]

permissions:
  id-token: write       # Required for cryptographic GitHub OIDC binding
  contents: read        # Required to checkout tracked source files
  pull-requests: write  # Required to post/update 4-Part Remediation PR summary

jobs:
  revise-verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Run ReVISE Verify AST/CPG & Gas Guard
        uses: Thinmath/revise-verify-action@v1
        with:
          api-key: ${{ secrets.REVISE_API_KEY }}
          deep-verify: "false"       # Set "true" to run Verified Patch + EVM Deploy-Gas Scorecard
          fail-on-severity: "HIGH"
```

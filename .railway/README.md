# Railway Infrastructure as Code

This directory contains the Railway project definition in
[Infrastructure as Code](https://docs.railway.com/infrastructure-as-code) form. Config as Code
(`railway.json` / `railway.toml`) is deprecated and will not be read after 2027-01-01, so IaC is the
only supported option here.

- [`railway.ts`](./railway.ts) — single source of truth for **one environment at a time**. Declares
  `loete-db` (PostgreSQL + pgvector), `backend`, and `frontend` plus their variables; test vs.
  production differences are driven by `ctx.isEnvironment("production")`.

Secrets (`JWT_SECRET`, `POSTGRES_PASSWORD`) are never stored in git: they are generated per
environment via `${{secret(...)}}` generators and kept sealed on Railway.

## Setup (one time)

Install the SDK at the **repository root** — the CLI evaluates `.railway/railway.ts` with it:

```bash
cd /workspaces/loete
npm ci                # or: just railway-setup
```

Then install and log in to the Railway CLI:

```bash
curl -fsSL railway.com/install.sh | bash
railway login
```

## Commands

Run from the repository root (or any subdirectory of it — the CLI walks up to the nearest
`.railway/railway.ts`):

```bash
railway link --project loete --environment test    # once, connects repo + environment
railway config plan                                # preview changes (safe, read-only)
railway config apply                                # review + apply (runs a fresh plan first)
railway config pull --force                         # (rarely) re-import Railway state into this file
```

Target an environment explicitly instead of linking to it:

```bash
railway config plan --environment test
railway config apply --environment production
railway config apply --yes --confirm-destructive    # non-interactive; destructive ops need this flag
```

Or use the justfile recipes: `just railway-setup`, `just railway-login`, `just railway-link`,
`just railway-plan [env]`, `just railway-apply [env]`, `just railway-stop|start <env> [service...]`,
`just railway-status <env> [service...]`.

## Automation

A push to `main` builds and pushes both images (`:latest` + `:<commit-sha>`); Railway image
auto-updates (configured in this file for `test`) then redeploy the test services on their own —
CI holds no Railway credentials for that. The reusable job
[`_deploy-railway.yml`](../.github/workflows/_deploy-railway.yml) runs in `api` mode only when a
project token is passed as a secret; without one it falls back to `verify-only`, probing the public
URL. Production is promoted by hand — dashboard **Redeploy**, _Actions → Promote production_, or
`just railway-promote production frontend backend`.

`sleepApplication` is on for `backend`/`frontend` in **test only**, so an idle test environment stops
incurring compute costs; production stays awake. See the measurement and caveats in
[`docs/Railway-Deployment.md`](../docs/Railway-Deployment.md) (Phase 6).

## Environments

```bash
railway environment ls                       # list environments in the project
railway environment new test                 # create an (empty) environment
railway environment                          # switch environment interactively
railway link --project loete --environment production
```

A newly created Railway project always contains one environment named `production`; the IaC file's
gate depends on that exact name. Environments are fully isolated — a change applied to `test` never
touches `production`.

## Full runbook

**Step-by-step: create an empty project, deploy test first, verify, then promote to production — CLI
and IaC only (no dashboard clicks required).** See [`docs/Railway-Deployment.md`](../docs/Railway-Deployment.md).

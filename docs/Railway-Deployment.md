# Löte Deployment auf Railway — CLI Runbook

> **⚠️ Deprecated — superseded by Azure.** The stack is being migrated to Azure; the live IaC is
> [`.railway/railway.ts`](../.railway/railway.ts) only until cutover, after which this document and
> all `just railway-*` recipes are retired (see Phase 5 in [docs/Azure-Deployment.md](Azure-Deployment.md)).

Step-by-step instructions for standing the Löte stack (Spring Boot backend + Angular frontend +
PostgreSQL) up on [Railway](https://railway.com/) **from an empty project**, using the CLI and
Infrastructure as Code only. Deploy first into a **test** environment, verify it, then promote to
**production**.

This document is the single source of truth for deployment operations; the declarative definition
of _what_ gets deployed lives in [`.railway/railway.ts`](../.railway/railway.ts). Requirements
covered: 4.2 (consistent test environment), 5.2 (delivery services + automation), 5.3 (artifact
repository), 5.4 (packaging / release process).

> **GUI question:** no dashboard clicks are required for any step below. Environments can be
> created with `railway environment new`, services/variables/secrets/volumes with `railway config
apply`. The Railway web UI is listed in the fallback column only — if you prefer it, everything
> else stays CLI-driven.

---

## Architecture

```
                        ┌─────────────────────────────────────────────┐
   Browser ──HTTPS──►   │              FRONTEND SERVICE               │
                        │   nginx (static Angular SPA)                 │
                        │   listens on 4000                            │
                        │   /        → index.html / SPA fallback       │
                        │   /healthz → "ok"                            │
                        │   /api/    → proxy ▼                         │
                        └──────────────┬──────────────────────────────┘
                                       │ same-origin, no CORS needed
                                       │ Railway private network
                                       ▼ (backend.railway.internal:8080)
                        ┌─────────────────────────────────────────────┐
                        │              BACKEND SERVICE                │
                        │   Spring Boot (Java 25), context-path /api   │
                        │   Flyway migrations run at boot              │
                        └──────────────┬──────────────────────────────┘
                                       │ loete-db.railway.internal:5432
                                       ▼
                        ┌─────────────────────────────────────────────┐
                        │                LOETE-DB SERVICE             │
                        │   pgvector/pgvector:pg17                     │
                        │   database/user/password: loete              │
                        │   volume: loete-db-data (persistent)          │
                        └─────────────────────────────────────────────┘
```

Inter-service traffic runs over Railway's **private network** (`<service>.railway.internal`):
encrypted, free, and never exposed to the internet. Only `frontend` gets a public domain — that is
what makes same-origin `/api` calls possible without any CORS configuration on the backend.

### Component inventory (declared in `.railway/railway.ts`)

| Resource        | Kind    | Source                                    | Purpose                                |
| --------------- | ------- | ----------------------------------------- | -------------------------------------- |
| `loete-db`      | Service | Docker image `pgvector/pgvector:pg17`     | PostgreSQL 17 + pgvector, private only |
| `backend`       | Service | `ghcr.io/loete-app/loete/backend:latest`  | REST API, migrations, scheduler        |
| `frontend`      | Service | `ghcr.io/loete-app/loete/frontend:latest` | Angular SPA behind nginx               |
| `loete-db-data` | Volume  | –                                         | Persistent database storage            |

### Environment matrix

| Setting                  | `production` (default env)                         | `test`                              |
| ------------------------ | -------------------------------------------------- | ----------------------------------- |
| Railway environment name | exactly `production`                               | exactly `test`                      |
| `SPRING_PROFILES_ACTIVE` | `prod`                                             | `prod,testdata`                     |
| Seeding                  | none                                               | 10 demo events at boot (idempotent) |
| Image tag                | `:latest`, optionally pinned to a sha for releases | `:latest`                           |

Environment differences are encoded in `.railway/railway.ts` via `ctx.isEnvironment("production")`.
**Railway creates every new project with an environment literally named `production`**, so the
default environment needs no renaming. If you rename it, adjust that one check — the comparison is
exact (`name === "production"`).

---

## Phase 0 — Prerequisites (once per machine + once per repo)

### 0.1 Install the Railway CLI

```bash
curl -fsSL railway.com/install.sh | bash     # or: npm i -g @railway/cli (needs Node ≥ 20)
railway --version
railway whoami                                 # sanity check; login comes next
```

### 0.2 Log in

```bash
railway login                  # opens a browser and authenticates
# SSH session without a browser:
railway login --browserless
```

The token is stored by the CLI (keychain/file), never in this repository.

### 0.3 Install the IaC SDK at the repository root

`railway config plan/apply` evaluates `.railway/railway.ts` with the `railway` npm package, so it
must be installed **at the repo root** (`backend/package.json` would put it in the wrong place):

```bash
cd /workspaces/loete        # repo root
just railway-setup           # == npm ci
npx tsc --noEmit .railway/railway.ts   # optional: type-check the IaC file
```

### 0.4 Make the GitHub Packages public (one-time, needed by Railway)

CI pushes to `ghcr.io/loete-app/loete/{backend,frontend}`. Packages default to **private**, and a
private package cannot be pulled without credentials. Easiest fix: publish both as public.

```bash
# Anonymous pull check. ghcr.io always answers 401 on a bare manifest request, so first exchange
# the anonymous token and then read the manifest — HTTP 200 proves the package is public.
check_public() {
  local repo="$1" tag="${2:-latest}"
  local tok
  tok=$(curl -s "https://ghcr.io/token?scope=repository:${repo}:pull&service=ghcr.io" |
    python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
  curl -s -o /dev/null -w '%{http_code}\n' \
    -H "Accept: application/vnd.oci.image.index.v1+json" \
    -H "Authorization: Bearer $tok" \
    "https://ghcr.io/v2/${repo}/manifests/${tag}"
}
check_public loete-app/loete/backend     # expect 200
check_public loete-app/loete/frontend    # expect 200
```

`401`/`403` means private or not visible to anonymous pulls → GitHub repo → **Packages** → the
package → _Settings_ → _Change package visibility_ → **Public**. (`404` means the tag doesn't exist
yet — see 0.5.) A private registry instead needs credentials stored on each service; Railway can't
pull anonymously.

### 0.5 Make sure at least one image exists

The services reference `:latest`. Both images are produced by `.github/workflows/_build.yml` when
`ci.yml` runs (merge to `main`, or run the workflow manually from _Actions_). Trigger it once if you
want fresh images before applying:

```bash
gh workflow run ci.yml --ref main        # then watch: gh run watch
```

### 0.6 Project tokens for CI — optional, not needed today

CI now runs **without any Railway credential** (§Phase 6): pushes to `main` build and push images,
Railway image auto-updates redeploy `test`, and production is promoted by a manual click or one
local command (see Phase 5 / Phase 6). A token only adds capability: applying IaC from CI and
proving that the running image matches the commit that built it.

Create one **only if you are willing to verify your account**. Creating project tokens requires
verification, which for a trial account means adding a payment method — otherwise you get:

> _"Your account needs to be verified to create project tokens."_

What is usable once verification exists (all tested 2026-12-14):

| Token kind                               | `railway` CLI            | Raw GraphQL API          | Verdict                                          |
| ---------------------------------------- | ------------------------ | ------------------------ | ------------------------------------------------ |
| **Project token** (verification-gated)   | yes                      | yes                      | the only option that unlocks full CI automation  |
| Account / workspace token                | rejected                 | reads work, writes unknown | too broad for a deploy secret; the CLI refuses it |
| Your OAuth login session                 | yes, locally only        | —                        | expires within an hour; never fits CI            |

Skip this section unless you hit that wall. If you do get a project token, create one **per target
environment** — a project token is bound to the environment it was created for, so the `test` token
must not be used against `production`. Store them as repository secrets:

| Secret                    | Environment  | Unlocks                                                                   |
| ------------------------- | ------------ | ------------------------------------------------------------------------ |
| `RAILWAY_TOKEN_TEST`      | `test`       | _Actions → CI_ switches `verify-test` to `api` mode (applies IaC itself)  |
| `RAILWAY_TOKEN_PRODUCTION` | `production` | the promotion workflow applies IaC and asserts the running digest         |

```bash
# Repository secrets (needs repo write access):
gh secret set RAILWAY_TOKEN_TEST        # then paste the token when prompted
gh secret set RAILWAY_TOKEN_PRODUCTION  # only if you want CI to apply production too
```

> Tokens are displayed once. If you lose one, revoke and create a new one — and update both the
> repository secret and any local shell exports that used it. Without them everything still works;
> DAST (`dast.yml`) degrades gracefully to its hardcoded fallback URL.

---

## Phase 1 — Create the project and both environments (CLI, ~3 minutes)

### 1.1 Create the Railway project `loete`

```bash
cd /workspaces/loete
railway init --name loete        # creates + links the project to this directory
railway status                   # confirm: workspace, project, linked environment
```

A brand-new project comes with a single environment named **`production`**. If you want it in a
specific workspace: `railway init --name loete --workspace "My Team"`.

### 1.2 Create the `test` environment

```bash
railway environment new test        # empty environment (no services copied)
railway environment ls              # → production, test
```

> Fallback if you prefer the dashboard: _Project Settings → Environments → + New Environment → Empty
> Environment_. Do **not** use "Duplicate" here — a duplicate would copy `production`'s staged
> service graph and configuration; we want the IaC file to create everything from scratch.

### 1.3 Link this directory to the test environment first

We deploy test first, so that is the default link for day-to-day commands:

```bash
railway link --project loete --environment test
railway status                       # should now show project=loete env=test
```

Switch later with `railway environment production` / `railway link --project loete --environment
production`, or pass `-e/--environment <env>` explicitly to any command.

---

## Phase 2 — First deploy into `test` (IaC apply)

### 2.1 Preview the change set

```bash
railway config plan                  # uses the linked environment (test)
# or target it explicitly:
railway config plan --environment test --show-values    # secrets are still redacted
```

Expected output shape:

```txt
Railway configuration
Using .railway/railway.ts
Environment test

Plan: 4 to add, 0 to change, 0 to destroy
  + Create volume loete-db-data
  + Create service loete-db
  + Create service backend
  + Create service frontend

Next
  • Run railway config apply to apply these changes.
```

Review it line by line before applying. `plan` never changes anything and is safe to re-run.

### 2.2 Apply

```bash
railway config apply                 # runs a fresh plan, asks for confirmation
```

Non-interactive / scripted variant (destructive changes additionally need `--confirm-destructive`):

```bash
railway config apply --yes --confirm-destructive
```

This creates the three services and the database volume in `test`, generates two sealed secrets
(`POSTGRES_PASSWORD`, `JWT_SECRET`) on Railway, mounts the volume, wires the private-network host
names, and sets health checks (`/api/actuator/health` for backend, `/healthz` for frontend). The
backend deployment blocks until its health check returns 2xx, so the services come up in dependency
order.

Watch it happen:

```bash
railway logs -s backend -f           # Flyway migrations, then "Started LoeteApplication"
railway logs -s frontend -f          # nginx picks up /etc/nginx/conf.d/default.conf
```

### 2.3 Pin the environment (recommended, optional)

Adding `id` to the project call makes later applies refuse to run against a different project:

```ts
return project("loete", { id: "<project-id from railway status --json>", resources: [...], ... });
```

Get it with `railway status --json | jq -r '.project.id'`. Not required — skip if you prefer the
interactive link.

---

## Phase 3 — Verify the test deployment

### 3.1 Get the public frontend URL

```bash
railway domain list -s frontend      # existing Railway-provided domains (one per service)
railway domain -s frontend           # or generate a free *.up.railway.app domain if none exists
railway status                       # shows project, env and service domains
```

Export it once so the checks below are copy-paste ready:

```bash
export FRONTEND_URL="https://<your-frontend-domain>"
```

### 3.2 Health + proxy smoke tests

```bash
curl -s "$FRONTEND_URL/healthz"                                  # expect "ok"
curl -sI "$FRONTEND_URL/" | head -1                              # expect HTTP/2 200
curl -s "$FRONTEND_URL/api/events?limit=5" | head -c 400         # expect JSON event list (seeded)
curl -s -X POST "$FRONTEND_URL/api/auth/register" \
     -H 'Content-Type: application/json' \
     -d '{"email":"qa@example.com","password":"Passw0rd!","name":"QA"}'   # expect 201 or 409
```

A `502` on any `/api/*` path means the nginx proxy cannot reach the backend service (see
Troubleshooting).

### 3.3 Browser smoke test

Open `$FRONTEND_URL`: browse categories/cities, register a user, favorite an event, log out and back
in — that exercises JWT auth end to end through the proxy with no CORS involvement.

### 3.4 Inspect the stack from the CLI

```bash
railway ssh -s backend            # shell inside the container (jstack/jcmd available via JDK image)
railway connect loete-db          # psql against the database over the private network
railway logs -s backend -n 200    # recent backend logs
railway metrics -s frontend       # CPU/memory/HTTP metrics
```

### 3.5 Expected test data

`TestDataSeeder` (profile `testdata`, active in this environment) seeds 10 synthetic events on the
first boot; it is idempotent, so restarts do not duplicate rows. Modes via the `LOETE_SEED` service
variable:

| `LOETE_SEED`              | Behavior                                           |
| ------------------------- | -------------------------------------------------- |
| unset / `small` (default) | seed 10 events                                     |
| `large`                   | seed 500 events                                    |
| `clear`                   | **deletes all events and favorites** — destructive |

Reset a test environment to a clean slate:

```bash
railway variable set LOETE_SEED=clear -s backend    # redeploy → wipes data
railway variable delete LOETE_SEED -s backend       # redeploy → seeds 10 again
railway redeploy -s backend
```

---

## Phase 4 — Promote to `production`

The IaC file is the same for both environments; only the selected environment differs. Do this only
after `test` passed Phase 3.

### 4.1 Preview against production

```bash
railway config plan --environment production          # or: railway link --project loete --environment production && railway config plan
```

Check that the plan shows only what you expect (same 4 creates on first run, `SPRING_PROFILES_ACTIVE=prod`,
no `testdata` profile). Values are redacted by default; use `--show-values` only when reviewing
non-secret config.

### 4.2 Apply

```bash
railway config apply --environment production         # or link to production first, then plain apply
```

### 4.3 Image auto-updates (enabled for `test` via IaC)

This is the piece that makes "merge to main → `test` updates itself" work with no credentials in CI.
It is declared in `.railway/railway.ts`, not clicked in a dashboard:

```ts
const appImage = (imageName: string) =>
  isProduction ? image(imageName) : image(imageName, { autoUpdates: { type: "patch" } });

source: appImage("ghcr.io/loete-app/loete/backend:latest"),
```

- `type` selects the update policy (`disabled` | `patch` | `minor`). Our images are tagged `:latest`,
  which Railway treats as a non-semver tag: it redeploys on **any** new push to that tag, so the policy
  value matters mainly once you move to real version tags (§4.5).
- Omitting `schedule` means Railway's default window — _Anytime_. A schedule is a list of weekly UTC
  windows (`day` 0 = Sunday … 6 = Saturday, `startHour` 0–23 inclusive, `endHour` 1–24 exclusive);
  a window cannot cross midnight.
- Only Docker Hub and GHCR image sources support this — the SDK throws for anything else, so
  `loete-db` (`pgvector/pgvector:pg17`) stays unaffected.
- **Production is excluded on purpose.** Promotion must stay a deliberate act; enabling auto-updates
  there would let any push to `main` reach production. Turn it on later by adding `autoUpdates` to the
  production branch of `appImage()`, or per service in _Settings → Source → Configure Auto Updates_.

Check the rendered diff before applying — it should be exactly one line per service:

```bash
railway config plan --environment test          # ~ Update frontend source.autoUpdates.type (null → "patch")
railway config apply --environment test --yes
```

There is no CLI command for auto-updates (the GraphQL mutations `serviceInstanceAutoUpdateScheduleUpdate`
and `…Snooze` exist but are not surfaced), so schedule changes made in the dashboard will be overwritten
by the next IaC apply — keep them in this file.

### 4.4 Verify production

Repeat Phase 3.1–3.3 against the production frontend URL (export a different `FRONTEND_URL`).
Expect `/api/events` to return an **empty list** — production runs the plain `prod` profile, so no
seeding happens; real content comes from the Ticketmaster import. A good smoke set:

```bash
curl -s "$FRONTEND_URL/api/actuator/health"        # {"status":"UP"}
curl -s -o /dev/null -w '%{http_code}\n' "$FRONTEND_URL/"          # 200
curl -s -o /dev/null -w '%{http_code}\n' "$FRONTEND_URL/api/categories"   # 200, categories are seeded by Flyway
curl -s -o /dev/null -w '%{http_code}\n' \
     -X POST "$FRONTEND_URL/api/auth/login" -H 'Content-Type: application/json' \
     -d '{"email":"nobody@example.com","password":"wrong"}'        # 401 (no real account yet)
curl -s -o /dev/null -w '%{http_code}\n' "$FRONTEND_URL/api/favorites"   # 403 unauthenticated
```

Then check `railway logs --service backend` for two lines worth knowing:

- `Successfully applied 8 migrations to schema "public"` — Flyway ran cleanly on the new database.
- `Ticketmaster API key is not configured. Skipping event fetch.` — expected until `TICKETMASTER_API_KEY`
  is set (see below); without it production stays empty, so treat this as the one thing to do after
  first promote if you want real events on day one.

Both keys are already declared in `.railway/railway.ts` as `preserve()`, so a later apply will never
overwrite or delete them — you only have to fill in the value once, per environment:

```bash
railway variable set TICKETMASTER_API_KEY=<your-key> --service backend --environment production
railway redeploy -s backend --yes --environment production
```

It must be your own Ticketmaster Discovery API key — never a generated secret. `EMBEDDINGS_API_KEY`
(OpenRouter) is genuinely optional: while `VIBE_SEARCH_ENABLED=false`, the embedding service
short-circuits, so no background job spams errors once real events land. Only set it together with
`VIBE_SEARCH_ENABLED=true` when semantic search should go live.

Sealed values (`POSTGRES_PASSWORD`, `JWT_SECRET`) can only be changed by replacing the generator or
importing an existing secret; do not try to read them back from the CLI.

The first ~30 s of a fresh deployment may log a single frontend health-check failure (`connection
refused` on port 4000) before nginx starts serving; Railway retries and the service goes healthy
within a minute, so this is not actionable. Re-run the checks above — and only if they still fail,
`railway redeploy -s frontend --yes --environment production`.

### 4.5 Pinned releases for auditable rollbacks (optional)

CI tags every build with both `:latest` and `:<commit-sha>`. To freeze a release, point the IaC file
at the sha tag instead of `:latest`:

```ts
source: image("ghcr.io/loete-app/loete/backend:v1.2.3"),   // or :<commit-sha>
```

Then `railway config apply --environment production`. Roll back by switching the tag back and
applying, or redeploy an older deployment (`railway deployment list`).

---

## Phase 5 — Day-to-day update flow

1. Merge code to `main` → `ci.yml` runs lint/typecheck/tests/quality gates → `_build.yml` builds and
   pushes both images to ghcr.io as `:latest` **and** `:<commit-sha>`.
2. `test` picks up the new image **automatically** — image auto-updates are declared in
   `.railway/railway.ts` (Phase 4.3) and Railway redeploys when a new `:latest` digest appears in
   ghcr.io. Detection is cached, so expect minutes to hours, not seconds. `production` never does this
   on its own; promote it manually (§6). If you ever disable auto-updates, trigger a redeploy instead:
   ```bash
   railway redeploy -s backend        # or -s frontend, or switch env first
   ```
3. Health checks gate the rollout — Railway promotes a new deployment only when the service's
   configured health endpoint returns 2xx, so a broken image never reaches the live deployment.
4. After a **backend** redeploy, the frontend does not need restarting: `frontend/nginx.conf`
   re-resolves `backend.railway.internal` on every `/api` request (`resolver [fd12::10]`, Railway's
   private-network DNS server), so whichever endpoint Railway assigns to a new or woken-up backend
   container is always picked up. An image without that resolver config caches the startup-time
   address instead, and `/api` then hangs until the frontend itself is redeployed — see
   Troubleshooting below.

If `.railway/railway.ts` itself changes (new variables, resource edits), review and apply per
environment as in Phases 2 and 4 — never skip `plan`.

### Keeping test and production in sync (optional)

Railway can also copy services between environments from the dashboard (_Sync_ on the canvas). Since
this project manages everything through IaC, prefer the file-based flow above: it is reproducible and
auditable. If you duplicate an environment, note that **sealed variables are not carried over**, so
`POSTGRES_PASSWORD`/`JWT_SECRET` would have to be regenerated — our generators create fresh sealed
secrets on every apply anyway.

---

## Phase 6 — Continuous delivery (push → deploy, no Railway credentials in CI)

Everything above is manual CLI work for the first deploy. From a push to `main` onward CI takes over —
but **without** holding a Railway credential, because project tokens require account verification and
the CLI will not accept anything else. Verified on 2026-12-14:

| Credential                                | CLI (`RAILWAY_TOKEN` / `RAILWAY_API_TOKEN`) | Raw GraphQL (`Authorization: Bearer`) |
| ----------------------------------------- | ------------------------------------------ | ------------------------------------- |
| OAuth session token (your login)          | yes, locally                               | n/a                                   |
| **Project token** (verification-gated)    | yes                                        | yes                                   |
| Account / workspace token                 | **no** — `Unauthorized`, or _"A project token cannot target another project"_ | yes, for reads            |

So the flow is: CI builds images, Railway's **image auto-updates** redeploy `test` when a new `:latest`
digest lands in ghcr.io, and CI's last job only proves the running app is healthy — no auth needed.

| Trigger                                     | What happens                                                                                                   |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Push to `main`                              | Tests → images (`_build.yml`) → auto-updates redeploy `test` → `verify-test` probes the live app publicly      |
| Manual: _Promote production_                | Confirmation checkbox; applies IaC and asserts the digest only if `RAILWAY_TOKEN_PRODUCTION` is set           |

`.github/workflows/_deploy-railway.yml` picks its mode from whether `RAILWAY_TOKEN` is passed in:

**`api` mode** (project token available — e.g. a paid account later):

1. installs the **pinned** Railway CLI (5.81.1 — the version this IaC was verified against, and the
   minimum `railway config` needs),
2. runs `railway config plan --detailed-exit-code` and **fails immediately if the plan would destroy
   resources** — applies from CI are additive by design,
3. applies `.railway/railway.ts` to the target environment,
4. waits for both deployments to reach `SUCCESS` and asserts that the running image digest equals the
   one built for this commit (so a stale or unreviewed image can never be served),
5. resolves the frontend domain via the CLI.

**`verify-only` mode** (no token — what `main` uses today): needs a `frontend_url` input, skips every
CLI step, and probes with ~7.5 minutes of patience (`90 × 5 s`) because auto-update detection is
cached and can take minutes to hours: `/healthz`, `/api/actuator/health` (nginx → backend over the
private network) and `/api/categories` **with an `Origin` header** — a `403` here means the CORS
regression is back, so the job fails fast instead of retrying.

Promotion to production stays manual on purpose: `deploy-production.yml` gates behind a boolean input
and sets `concurrency: railway-deploy-production`, so two promotions can never overlap. Without a
production token it runs in `verify-only` mode and writes the exact promotion commands into the job
summary; with one, it does the full deploy. A GitHub **Environment** with required reviewers is the
stronger upgrade once repo admin access allows it — the checkbox works today without any setup.

```bash
just railway-promote production frontend backend   # local CLI session, pulls the newest :latest
# or: dashboard → project loete → environment production → service → Deployments → redeploy
```

### Cost control while idle

Measured usage on this project was **$0.0105 over ~74 h** (CPU $0.0027, memory $0.0078) ≈ **~$0.1 per
month** at current sizing — the trial credits are barely scratched, so caps matter more than shutdowns.

- `sleepApplication` (Railway's serverless mode) is enabled for `backend` and `frontend` in
  **`test` only**; production keeps its containers running because a slept chain of frontend → backend
  makes the first click after an idle period error-prone.
- **Measured on 2026-12-14 (test env, ~8 min idle):** `frontend` reached `SLEEPING` (`stopped: true`) —
  sleep works and is transparent: the first request took **1.6 s**, everything after was ~150 ms, and
  `/api/categories` still returned 200 through the proxy. `backend`, however, **stayed awake** —
  HikariCP's default `minimum-idle: 10` holds ten connections open to `loete-db`, and that internal
  traffic counts as activity. `application.yml` now sets `hikari.minimum-idle: 0` with a 30 s
  `idle-timeout` so the pool drains when unused; re-check after the next test deploy with
  `railway service status -s backend -e test --json | jq .stopped`. A genuine API cold start is bounded
  by Spring Boot's ~14 s startup, which is why sleep stays off in production until it is observed to be
  safe.
- Caveats that decide whether this saves anything: it applies at **container creation** (so a redeploy
  is required), inactivity is measured by **outbound** traffic, and Railway's own health-check pings or
  any open connection pool can keep a service awake — the HikariCP finding above is exactly that.
- `railway usage limit set` needs a **paid subscription** — on trial it returns _"Usage limits require
  an active subscription"_. Set soft ($5) and hard ($10) caps once you upgrade; at this burn rate a
  hard cap will not bite for months, but it turns a runaway deployment into an invoice you never pay.

Explicit stop/start, independent of `sleepApplication` (region is `iad`, services are named explicitly
so nothing can be scaled by accident — never pass `loete-db`):

```bash
just railway-stop test                  # 0 replicas: billing stops
just railway-start test backend frontend
just railway-status test                # shows whether each service is stopped/sleeping
just railway-deployments production backend frontend
```

---

### `backend`

| Variable                 | Value / meaning                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | `jdbc:postgresql://loete-db.railway.internal:5432/loete` — the `jdbc:` prefix is mandatory, pgjdbc rejects a bare `postgresql://` URL |
| `DATABASE_USERNAME`      | `loete`                                                                                                                               |
| `DATABASE_PASSWORD`      | reference to the sealed generator on `loete-db`                                                                                       |
| `SPRING_PROFILES_ACTIVE` | `prod` (production) / `prod,testdata` (test)                                                                                          |
| `JWT_SECRET`             | `${{secret(96)}}`, sealed — HS512 requires ≥ 64 bytes                                                                                 |
| `SERVER_PORT`            | `8080`                                                                                                                                |
| `VIBE_SEARCH_ENABLED`    | `false` until an embeddings key is configured                                                                                         |
| `CORS_ORIGINS`           | `https://*.up.railway.app` in production, plus `http://localhost:4200` in test — see the note below                                   |

Health check: `/api/actuator/health` (must be UP, including DB connectivity).

> **Why `CORS_ORIGINS` is set at all:** [`application.yml`](../backend/src/main/resources/application.yml)
> defaults it to `http://localhost:4200`. Every browser request carries an `Origin` header — even
> same-origin ones routed through the nginx proxy — and Spring rejects anything not listed with
> `403 Invalid CORS request`, so login/register fail from any deployed frontend unless this is set.
> Add a literal origin here if the app ever moves to a domain outside `*.up.railway.app`.

Optional integrations — both are declared in `.railway/railway.ts` with `preserve()`, which means
the file owns their _name_ but never overwrites a value you set on Railway:

| Variable                                               | Purpose                                                |
| ------------------------------------------------------ | ------------------------------------------------------ |
| `TICKETMASTER_API_KEY`                                 | Import real events from the Ticketmaster Discovery API |
| `EMBEDDINGS_API_KEY` (plus `VIBE_SEARCH_ENABLED=true`) | OpenRouter embeddings for semantic/vibe search         |

Fill them with `railway variable set KEY=<value> --service backend --environment <env>` and redeploy
the service. The endpoint/model defaults stay as declared in
[`application.yml`](../backend/src/main/resources/application.yml) — overriding them on Railway would
need a declaration here too, since a managed `apply` removes undeclared variables.

### `frontend`

| Variable | Value  | Meaning                                                                           |
| -------- | ------ | --------------------------------------------------------------------------------- |
| `PORT`   | `4000` | nginx listens on a fixed port; this tells Railway where to route and health-check |

Health check: `/healthz`. The container proxies `/api/` to
`http://backend.railway.internal:8080` — see [`frontend/nginx.conf`](../frontend/nginx.conf). The
app calls **relative** `/api` URLs ([`environment.ts`](../frontend/src/environments/environment.ts)),
so requests are same-origin and no CORS configuration is needed on Railway. Only if you ever expose
the backend directly should you set `CORS_ORIGINS` there instead.

### `loete-db`

Mirrors [`compose.yaml`](../compose.yaml): image `pgvector/pgvector:pg17`, database/user/password
`loete`, data persisted on volume `loete-db-data` (mounted at `/var/lib/postgresql/data`). Private by
default — no TCP proxy, no public exposure. Rotate credentials later by replacing the generator with
a sealed value; keep backend and DB passwords in sync when doing so.

---

## Troubleshooting

| Symptom                                                                        | Cause / fix                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/*` through the frontend returns `502`                                    | Backend service name ≠ `backend`, or the backend is not deployed in this environment → update the hostname in `frontend/nginx.conf` (`proxy_pass http://<name>.railway.internal:8080;`), rebuild and push the image                                                            |
| Deployment stuck on health check (backend)                                     | Read logs: DB unreachable (service/volume name changed, Flyway failure), or missing `JWT_SECRET` in the `prod` profile                                                                                                                                                         |
| Image pull failed / `unauthorized`                                             | ghcr package is private → make it public (Phase 0.4) or configure registry credentials on the service                                                                                                                                                                          |
| `plan`/`apply` cannot find a configuration file                                | Run from the repo root or any subdirectory of it — the CLI walks up to the nearest `.railway/railway.ts`; override with `--file`                                                                                                                                               |
| `apply` removed variables you didn't declare                                   | The IaC file owns every variable on its services. Import first with `railway config pull --environment <env>` and merge what must survive into `.railway/railway.ts`, then plan again                                                                                          |
| Login/token errors right after a redeploy                                      | Expected: secrets are generated per environment, so existing sessions/tokens are invalidated                                                                                                                                                                                   |
| Test environment has no events                                                 | Profile list must contain `testdata`; check logs for `TestDataSeeder`; confirm `LOETE_SEED` is not `clear`                                                                                                                                                                     |
| Production returns no events                                                   | `TICKETMASTER_API_KEY` unset — the sync job logs `Ticketmaster API key is not configured. Skipping event fetch.` Set it per Phase 4.4 and redeploy backend                                                                                                                     |
| One health-check failure right after a deploy                                  | Expected on first boot (nginx binds port 4000 a few seconds after start, Railway retries); self-heals in ~a minute — act only if the checks above keep failing, then `railway redeploy -s <service> --yes`                                                                     |
| Every `/api/*` call stalls ~30 s then 502; nginx logs `recv() failed (111: Connection refused) while resolving, resolver: 127.0.0.11` | A `resolver 127.0.0.11 …` block ended up in `frontend/nginx.conf`. Railway containers have no Docker-style embedded DNS — their nameserver is `fd12::10` from the generated `/etc/resolv.conf`, so that resolver refuses every lookup. Replace it with the per-request config from `frontend/nginx.conf` (`resolver [fd12::10] valid=5s ipv6=on;` + a variable upstream), then rebuild/redeploy the frontend image |
| Every `/api/*` call hangs after a backend redeploy, or once after the backend wakes from sleep | Railway reassigns `backend.railway.internal`'s private-network endpoint whenever the backend container (re)starts. A literal `proxy_pass` caches the startup-time address and every later call dies on it. Fixed by the per-request resolver in `frontend/nginx.conf`; if you're running an image that predates it, redeploy the frontend to pick up a fixed one |
| A CI deploy fails with `Unauthorized` / "environment not found"            | Only possible in `api` mode, i.e. when a project token secret exists. Project tokens are bound to one environment: `RAILWAY_TOKEN_TEST` must target `test`, `_Promote production_ uses `RAILWAY_TOKEN_PRODUCTION`. The verify-only job never runs the CLI — see §0.6 |
| An `api`-mode deploy fails on "Plan would destroy resources"               | `.railway/railway.ts` diverges from the live environment in a destructive way (resource removed/renamed). Review locally with `railway config plan --environment <env>` first; never force it through CI                                                       |
| A service in `test` stays awake despite `sleepApplication`                  | Railway health-check pings and open connection pools count as activity. Measure before assuming savings (`railway status`, deployment list); fall back to `just railway-stop test` / `just railway-start test`                                                        |
| Frontend shows old release                                                     | `index.html` is served `no-cache`, but asset URLs are fingerprinted — hard-refresh, or redeploy the frontend service                                                                                                                                                           |

---

## Command cheat sheet

```bash
# one-time setup (Phase 0)
railway login && cd /workspaces/loete && just railway-setup

# project + environments (Phase 1)
railway init --name loete
railway environment new test
railway link --project loete --environment test

# test deploy + verify (Phases 2–3)
railway config plan
railway config apply
railway logs -s backend -f
railway domain -s frontend && export FRONTEND_URL=...

# promote production — pick one (no token needed either way)
just railway-promote production frontend backend   # local session; redeploy-from-source
railway config plan --environment production        # review, then apply if you must

# day to day (Phase 5)
railway environment                # switch environment interactively
railway status                     # where am I?
just railway-deployments test      # recent deployments + image digests per service

# cost control (Phase 6)
just railway-stop test             # scale test to 0 replicas (stops billing)
just railway-start test            # scale back up
just railway-status test           # stopped / sleeping per service
```

Justfile recipes: `just railway-setup`, `just railway-login`, `just railway-link`,
`just railway-plan [env]`, `just railway-apply [env]`, plus the Phase 6 helpers
(`railway-stop`, `railway-start`, `railway-status`, `railway-deployments`, `railway-promote`).

Pushes to `main` no longer need any of the above: CI builds and pushes the images, Railway image
auto-updates then redeploy `test` on their own (within its update-cache window). Production is
promoted by hand — dashboard **Redeploy**, _Actions → **Promote production_ (verify-only unless a
token exists), or `just railway-promote` from your terminal.

---

## Requirement mapping (Praxissemester-Bewertung)

| Requirement                                   | How it is covered here                                                                                                                                                                                      |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.2 Consistent test environment, Docker-based | Isolated Railway `test` environment with the identical image/DB configuration as production; demo data seeding; access controlled via Railway project membership                                            |
| 5.2 Delivery services + automation            | **Railway Infrastructure as Code** (`.railway/railway.ts`, CLI `plan`/`apply`, private networking, health checks, persistent volume) — declarative, version-controlled in git, reproducible per environment; Railway image auto-updates then redeploy `test` on every push to main, and promotion is manual (§Phase 6)   |
| 5.3 Components + artifact repositories        | Docker images built by GitHub Actions and published to ghcr.io (the team's registry); lint/typecheck/tests run before any image is pushed                                                                   |
| 5.4 Packaging / release process               | Images are the deployable unit; CI pushes `:latest` + `:<commit-sha>` tags, sha pinning gives auditable releases, documented update/rollback flow, health-checked zero-downtime rollouts                    |

## Related files

- [`.railway/railway.ts`](../.railway/railway.ts) — Infrastructure as Code (source of truth)
- [`.github/workflows/_deploy-railway.yml`](../.github/workflows/_deploy-railway.yml) — reusable deploy job; `api` mode applies IaC when a token is passed, otherwise `verify-only` just probes the public URL
- [`.github/workflows/deploy-production.yml`](../.github/workflows/deploy-production.yml) — manual promotion to production
- [`frontend/nginx.conf`](../frontend/nginx.conf) — SPA + `/api` reverse proxy + health endpoint
- [`compose.yaml`](../compose.yaml) — local development parity reference
- [`.github/workflows/_build.yml`](../.github/workflows/_build.yml) — build & push pipeline to ghcr.io (run by [`ci.yml`](../.github/workflows/ci.yml))

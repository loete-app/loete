set dotenv-load
set dotenv-filename := "backend/.env"

# List all available recipes
default:
    @just --list

# ── Dev ──────────────────────────────────────────────────────────────

# Start the Angular dev server
[group('dev')]
dev-frontend:
    cd frontend && pnpm start

# Start Spring Boot with hot reload (devtools)
[group('dev')]
dev-backend:
    cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev

# ── Docker ───────────────────────────────────────────────────────────

# Start postgres
[group('docker')]
up:
    docker compose up -d postgres

# Stop all services
[group('docker')]
down:
    docker compose down

# Show service logs (pass service name to filter)
[group('docker')]
logs *args:
    docker compose logs {{ args }}

# Deploy all services (postgres + backend + frontend containers)
[group('docker')]
deploy:
    docker compose --profile deploy up -d

# Rebuild and deploy all services
[group('docker')]
deploy-build:
    docker compose --profile deploy up -d --build

# ── Lint ─────────────────────────────────────────────────────────────

# Lint frontend (ESLint)
[group('lint')]
lint-frontend:
    cd frontend && pnpm exec ng lint

# Lint backend (Checkstyle)
[group('lint')]
lint-backend:
    cd backend && ./mvnw checkstyle:check

# Lint all
[group('lint')]
lint: lint-frontend lint-backend

# ── Format ───────────────────────────────────────────────────────────

# Format frontend (Prettier)
[group('format')]
fmt-frontend:
    cd frontend && pnpm exec prettier --write "src/**/*.{ts,html,scss,json}"

# Format backend (google-java-format via Spotless)
[group('format')]
fmt-backend:
    cd backend && ./mvnw spotless:apply

# Format all
[group('format')]
fmt: fmt-frontend fmt-backend

# Check frontend formatting
[group('format')]
fmt-check-frontend:
    cd frontend && pnpm exec prettier --check "src/**/*.{ts,html,scss,json}"

# Check backend formatting
[group('format')]
fmt-check-backend:
    cd backend && ./mvnw spotless:check

# Check all formatting
[group('format')]
fmt-check: fmt-check-frontend fmt-check-backend

# ── Typecheck ────────────────────────────────────────────────────────

# Type-check the Angular frontend
[group('check')]
typecheck:
    cd frontend && pnpm exec tsc --noEmit -p tsconfig.app.json

# Run all checks (typecheck + lint + format check)
[group('check')]
check: typecheck lint fmt-check

# ── Test ─────────────────────────────────────────────────────────────

# Test frontend
[group('test')]
test-frontend:
    cd frontend && pnpm test

# Test backend
[group('test')]
test-backend:
    cd backend && ./mvnw test

# Test all
[group('test')]
test: test-frontend test-backend

# ── Coverage ────────────────────────────────────────────────────────

# Backend tests with coverage check (JaCoCo 85% enforcement)
[group('test')]
test-coverage-backend:
    cd backend && ./mvnw verify

# Frontend tests with coverage
[group('test')]
test-coverage-frontend:
    cd frontend && pnpm exec ng test --watch=false

# All coverage checks
[group('test')]
test-coverage: test-coverage-backend test-coverage-frontend

# ── E2E ─────────────────────────────────────────────────────────────

# Run Playwright E2E tests (starts postgres, backend, and frontend automatically)
[group('test')]
test-e2e: up
    cd frontend && pnpm exec playwright test

# ── Build ────────────────────────────────────────────────────────────

# Build frontend for production
[group('build')]
build-frontend:
    cd frontend && pnpm run build

# Build backend jar
[group('build')]
build-backend:
    cd backend && ./mvnw package -DskipTests

# Build all
[group('build')]
build: build-frontend build-backend

# ── Install ──────────────────────────────────────────────────────────

# Install frontend dependencies
[group('install')]
install-frontend:
    cd frontend && pnpm install

# Resolve backend Maven dependencies
[group('install')]
install-backend:
    cd backend && ./mvnw dependency:resolve

# Install all dependencies
[group('install')]
install: install-frontend install-backend

# ── Azure Infrastructure (OpenTofu) ───────────────────────────────────────
# Initialize OpenTofu for one environment (test / prod). Local runs cannot use the CI managed
# identity (OIDC tokens only exist on runners), so they need an SP client secret from a tenant
# admin — see docs/Azure-Deployment.md Phase 0.3. Names are duplicated in _provision-azure.yml;
# change both if they're taken globally.

# Initialize OpenTofu for one environment (test / prod); requires `az login` and Phase 0 bootstrap
[group('azure')]
azure-init env="test":
    cd infra/{{ env }} && tofu init \
        -backend-config="resource_group_name=rg-loete-azureops" \
        -backend-config="storage_account_name=loeteazureops" \
        -backend-config="container_name=tfstate-{{ env }}" \
        -backend-config="key={{ env }}.tfstate"

# Plan changes for one environment. Requires secrets.local.tfvars (see docs/Azure-Deployment.md Phase 0).
[group('azure')]
azure-plan env="test":
    cd infra/{{ env }} && tofu plan -var-file=secrets.local.tfvars

# Apply changes for one environment (review the plan first!)
[group('azure')]
azure-apply env="test":
    cd infra/{{ env }} && tofu apply -var-file=secrets.local.tfvars

# Print state outputs (resource names, Key Vault name, …)
[group('azure')]
azure-output env="test":
    cd infra/{{ env }} && tofu output

# Destroy one environment completely (database included — destructive)
[group('azure')]
azure-destroy env="test":
    cd infra/{{ env }} && tofu destroy -var-file=secrets.local.tfvars

# Check formatting of all IaC files
[group('azure')]
azure-fmt-check:
    cd infra && tofu fmt -check -recursive

# Format all IaC files in place
[group('azure')]
azure-fmt:
    cd infra && tofu fmt -recursive

# ── Test Data ────────────────────────────────────────────────────────

# Seed 10 test events
[group('test')]
seed-test:
    cd backend && LOETE_SEED=small ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev,testdata

# Seed 500 test events
[group('test')]
seed-test-large:
    cd backend && LOETE_SEED=large ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev,testdata

# Clear all events and favorites
[group('test')]
seed-test-clear:
    cd backend && LOETE_SEED=clear ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev,testdata

# ── Railway (Infrastructure as Code) ───────────────────────────────────────

# Project ID of the `loete` project — passed explicitly because a name is ambiguous
# and the CLI does not accept a bare project id for some subcommands.
railway-project := "6b16f903-4a41-4af2-af2d-929644fee8c3"

# Region of the `test` environment only — production is deployed in `iad` (verify with
# `railway deployment list -s <service> -e production --json` before reusing these recipes there).
railway-region := "us-west2"

# Install the Railway SDK used by .railway/railway.ts (once per clone)
[group('railway')]
railway-setup:
    npm ci

# Authenticate the Railway CLI (opens a browser)
[group('railway')]
railway-login:
    railway login

# Link this repository to a Railway project/environment (interactive)
[group('railway')]
railway-link:
    railway link

# Preview IaC changes; pass an environment name or id, else the linked one
[group('railway')]
railway-plan env="":
    @if [ -n "{{env}}" ]; then railway config plan --environment "{{env}}"; else railway config plan; fi

# Apply IaC changes for an environment (review the plan first!)
[group('railway')]
railway-apply env="":
    @if [ -n "{{env}}" ]; then railway config apply --environment "{{env}}"; else railway config apply; fi

# Deployment status per service, including whether it is stopped or sleeping.
# Usage: just railway-status <environment> [service...] — e.g. `just railway-status test`
[group('railway')]
railway-status env *services:
    @if [ -z "{{services}}" ]; then echo "usage: just railway-status <environment> [service...]" >&2; exit 1; fi; \
    for s in {{services}}; do \
        echo "--- $s ---"; \
        railway service status -p "{{railway-project}}" -s "$s" -e "{{env}}"; \
    done

# Scale services to zero replicas — stops compute billing while the stack is idle.
# Never pass loete-db: nothing can wake the API up if its database is down.
# Usage: just railway-stop <environment> [service...] — e.g. `just railway-stop test`
[group('railway')]
railway-stop env *services:
    @if [ -z "{{services}}" ]; then echo "usage: just railway-stop <environment> [service...]" >&2; exit 1; fi; \
    for s in {{services}}; do \
        echo "stopping $s"; \
        railway scale "{{railway-region}}"=0 -p "{{railway-project}}" -s "$s" -e "{{env}}"; \
    done

# Scale services back to one replica (after railway-stop, or before enabling sleep).
# Usage: just railway-start <environment> [service...] — e.g. `just railway-start test backend frontend`
[group('railway')]
railway-start env *services:
    @if [ -z "{{services}}" ]; then echo "usage: just railway-start <environment> [service...]" >&2; exit 1; fi; \
    for s in {{services}}; do \
        echo "starting $s"; \
        railway scale "{{railway-region}}"=1 -p "{{railway-project}}" -s "$s" -e "{{env}}"; \
    done

# Print recent deployments per service so a just-applied change can be confirmed.
# Usage: just railway-deployments <environment> [service...] — e.g. `just railway-deployments production backend frontend`
[group('railway')]
railway-deployments env *services:
    @if [ -z "{{services}}" ]; then echo "usage: just railway-deployments <environment> [service...]" >&2; exit 1; fi; \
    for s in {{services}}; do \
        echo "--- $s ---"; \
        railway deployment list -p "{{railway-project}}" -s "$s" -e "{{env}}" --limit 10; \
    done

# Redeploy services so they pull the newest :latest image from ghcr — the manual promotion step
# used when CI has no Railway project token (see deploy-production.yml and .railway/README.md).
# Usage: just railway-promote <environment> [service...] — e.g. `just railway-promote production frontend backend`
[group('railway')]
railway-promote env *services:
    @if [ -z "{{services}}" ]; then echo "usage: just railway-promote <environment> [service...]" >&2; exit 1; fi; \
    for s in {{services}}; do \
        echo "--- redeploying $s in {{env}} ---"; \
        railway service redeploy -p "{{railway-project}}" -s "$s" -e "{{env}}" --from-source --yes; \
    done

# Sleep-on-idle is configured per environment in .railway/railway.ts. Compute usage limits need a
# paid subscription (`railway usage limit set` returns "Usage limits require an active subscription"
# on trial), so cost control here relies on sleepApplication + the recipes above instead.

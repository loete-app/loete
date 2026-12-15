# Löte Infrastructure — Azure

OpenTofu configuration for the Löte stack on Azure. The full operational runbook — including
every command you run yourself and when — lives in [`docs/Azure-Deployment.md`](../docs/Azure-Deployment.md).

## Layout

```
infra/
  modules/stack/        # everything one environment needs (RG, Key Vault, PostgreSQL, Container Apps)
  test/                 # test environment stack
    main.tf             # backend config, variables and module wiring; env-specific knobs live here
    secrets.example.tfvars
  prod/                 # production environment stack (same structure)
```

Each environment directory is an independent OpenTofu root; nothing is shared between them. State
lives remotely in an Azure Blob bucket (created once, see the runbook Phase 0) so CI runs and local
`just azure-*` runs operate on the same stack. `*.local.tfvars` are gitignored; the committed
`main.tf` per environment holds only non-secret configuration.

## Who applies this

- **Default:** CI. Pushing to `main` triggers `.github/workflows/_provision-azure.yml`
  (via `ci.yml`) which plans and applies the test stack, then promotes the new image. Production is
  provisioned + promoted only via the manual-confirmation workflow
  (`deploy-production.yml`). The apply aborts if the plan would destroy anything.
- **Escape hatch:** locally with `just azure-init|plan|apply|output <env>` (requires Azure CLI,
  OpenTofu and a logged-in session — see runbook Phase 0).

## Resources created by `modules/stack`

| Resource                  | Name pattern                     | Notes                                                              |
| ------------------------- | -------------------------------- | ------------------------------------------------------------------ |
| Resource group            | `rg-loete-<env>`                 | One per environment                                                 |
| Key Vault (standard)      | `kvloete<env>`                   | Holds `jwt-secret` and `database-password`, both generated          |
| PostgreSQL Flexible Server | `loete-db-<env>`                | B1ms, PG 16, pgvector enabled manually after first apply            |
| Container Apps environment | `loete-env-<env>`               | Consumption-based                                                    |
| Container app `backend`   | `loete-backend-<env>`            | Spring Boot from ghcr.io, port 8080, system-assigned managed identity |
| Container app `frontend`  | `loete-frontend-<env>`           | nginx SPA + `/api` proxy to the backend, port 4000                   |

Images are consumed as `:latest`; CI promotes a specific commit via `az containerapp update`
(`.github/workflows/_deploy-azure.yml`). Terraform owns infrastructure only — image rollouts are
a separate, explicit step, which keeps promotion deliberate and auditable.

## Third-party keys

`ticketmaster_api_key` and `embeddings_api_key` are passed via a gitignored `secrets.local.tfvars`
in the environment directory (copy the example file first). Every local plan/apply must use
`just azure-*`, which always passes that file, so a plain `tofu apply` would not silently wipe
values you set there. The CI path reads them from repo secrets instead (`TICKETMASTER_API_KEY`,
optional), so both paths stay consistent across applies.

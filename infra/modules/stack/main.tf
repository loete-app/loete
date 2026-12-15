locals {
  resource_group_name       = "rg-loete-${var.environment}"
  key_vault_name            = "kvloete${var.environment}"
  postgres_server_name      = "loete-db-${var.environment}"
  container_app_environment = "loete-env-${var.environment}"
  backend_app_name          = "loete-backend-${var.environment}"
  frontend_app_name         = "loete-frontend-${var.environment}"
  image_base                = "ghcr.io/${var.image_repository}"
}

data "azurerm_client_config" "current" {}

resource "azurerm_resource_group" "main" {
  name     = local.resource_group_name
  location = var.location
}

# Generated once and stable across applies; rotate by replacing the secret in Key Vault.
resource "random_password" "database_password" {
  length  = 32
  special = false
}

resource "random_password" "jwt_secret" {
  length  = 96
  special = false
}

resource "azurerm_key_vault" "main" {
  name                = local.key_vault_name
  location            = var.location
  resource_group_name = azurerm_resource_group.main.name
  sku_name            = "standard"
  tenant_id           = data.azurerm_client_config.current.tenant_id
}

resource "azurerm_key_vault_secret" "database_password" {
  name         = "database-password"
  value        = random_password.database_password.result
  key_vault_id = azurerm_key_vault.main.id

  depends_on = [azurerm_key_vault_access_policy.ci]
}

# HS512 requires at least 64 bytes; mirrors the generator in .railway/railway.ts.
resource "azurerm_key_vault_secret" "jwt_secret" {
  name         = "jwt-secret"
  value        = random_password.jwt_secret.result
  key_vault_id = azurerm_key_vault.main.id

  depends_on = [azurerm_key_vault_access_policy.ci]
}

# Terraform needs to read its own secrets back (existence checks, later rotations). A data-plane
# access policy is deterministic and immune to RBAC propagation delays on student subscriptions.
resource "azurerm_key_vault_access_policy" "ci" {
  count = var.ci_principal_id != null && var.ci_tenant_id != null ? 1 : 0

  key_vault_id = azurerm_key_vault.main.id
  tenant_id    = var.ci_tenant_id
  object_id    = var.ci_principal_id

  secret_permissions = ["Get", "List"]
}

resource "azurerm_postgresql_flexible_server" "main" {
  name                   = local.postgres_server_name
  location               = var.location
  resource_group_name    = azurerm_resource_group.main.name
  version                = "15"
  administrator_login    = "loete"
  administrator_password = random_password.database_password.result
  sku_name               = "B_Standard_B1ms"

  # Container Apps egress IPs are dynamic, so the server must be reachable over its public
  # endpoint. Access is TLS-only (DATABASE_URL sets sslmode=require) and gated by a random
  # password; tighten with VNET integration or a Private Link once this stack is battle-tested.
  public_network_access_enabled = true
}

resource "azurerm_postgresql_flexible_server_database" "loete" {
  name      = "loete"
  server_id = azurerm_postgresql_flexible_server.main.id
}

resource "azurerm_postgresql_flexible_server_firewall_rule" "container_apps" {
  name             = "allow-container-apps"
  server_id        = azurerm_postgresql_flexible_server.main.id
  start_ip_address = "0.0.0.0"
  end_ip_address   = "255.255.255.255"

  depends_on = [azurerm_postgresql_flexible_server.main]
}

resource "azurerm_container_app_environment" "main" {
  name                = local.container_app_environment
  location            = var.location
  resource_group_name = azurerm_resource_group.main.name
}

resource "azurerm_container_app" "backend" {
  name                         = local.backend_app_name
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"

  identity {
    type = "SystemAssigned"
  }

  secret {
    name                = "DATABASE_PASSWORD"
    key_vault_secret_id = azurerm_key_vault_secret.database_password.id
    identity            = "System"
  }

  secret {
    name                = "JWT_SECRET"
    key_vault_secret_id = azurerm_key_vault_secret.jwt_secret.id
    identity            = "System"
  }

  ingress {
    external_enabled = true
    target_port      = 8080

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    container {
      name   = "backend"
      image  = "${local.image_base}/backend:latest"
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "SPRING_PROFILES_ACTIVE"
        value = var.spring_profiles_active
      }
      env {
        name  = "SERVER_PORT"
        value = "8080"
      }
      env {
        name  = "VIBE_SEARCH_ENABLED"
        value = var.vibe_search_enabled ? "true" : "false"
      }
      env {
        name  = "DATABASE_URL"
        value = "jdbc:postgresql://${azurerm_postgresql_flexible_server.main.fqdn}:5432/loete?sslmode=require"
      }
      env {
        name  = "DATABASE_USERNAME"
        value = "loete"
      }
      env {
        name  = "CORS_ORIGINS"
        value = var.cors_origins
      }
      env {
        name  = "TICKETMASTER_API_KEY"
        value = var.ticketmaster_api_key
      }
      env {
        name  = "EMBEDDINGS_API_KEY"
        value = var.embeddings_api_key
      }

      # Values resolved from the app-level secret blocks, backed by Key Vault via the
      # system-assigned managed identity (role assigned below).
      env {
        name        = "DATABASE_PASSWORD"
        secret_name = "DATABASE_PASSWORD"
      }
      env {
        name        = "JWT_SECRET"
        secret_name = "JWT_SECRET"
      }
    }
  }

  depends_on = [azurerm_postgresql_flexible_server_firewall_rule.container_apps]
}

resource "azurerm_container_app" "frontend" {
  name                         = local.frontend_app_name
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"

  ingress {
    external_enabled = true
    target_port      = 4000

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    container {
      name   = "frontend"
      image  = "${local.image_base}/frontend:latest"
      cpu    = 0.25
      memory = "0.5Gi"

      # The nginx entrypoint bakes this into the /api proxy config at container start (envsubst);
      # an empty value makes the proxy fail fast, so fill it in before verifying — runbook Phase 2.6.
      env {
        name  = "BACKEND_HOST"
        value = var.backend_host
      }
    }
  }

  depends_on = [azurerm_container_app.backend]
}

resource "azurerm_role_assignment" "backend_key_vault_reader" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Reader"
  principal_id         = azurerm_container_app.backend.identity[0].principal_id
}

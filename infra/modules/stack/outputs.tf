output "resource_group_name" {
  value = azurerm_resource_group.main.name
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}

output "postgres_server_fqdn" {
  value = azurerm_postgresql_flexible_server.main.fqdn
}

output "container_app_environment_name" {
  value = azurerm_container_app_environment.main.name
}

output "backend_app_name" {
  value = azurerm_container_app.backend.name
}

output "frontend_app_name" {
  value = azurerm_container_app.frontend.name
}

# Known after the first apply; these are the public Container Apps endpoints. Fill them into
# the environment's main.tf (cors_origins / backend_host) and re-apply — see runbook Phase 2.5/2.6.
output "backend_fqdn" {
  value = azurerm_container_app.backend.latest_revision_fqdn
}

output "frontend_fqdn" {
  value = azurerm_container_app.frontend.latest_revision_fqdn
}

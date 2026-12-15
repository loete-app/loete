terraform {
  required_version = ">= 1.6"

  # State lives in Azure Blob so CI runs and local `just azure-*` runs share it. Backend args
  # are passed at init time (justfile recipe / _provision-azure.yml); see runbook Phase 0.
  backend "azurerm" {}

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
    random = {
      source  = "hashicorp/random"
      version = ">= 3.5"
    }
  }
}

provider "azurerm" {
  features {}
}

variable "ticketmaster_api_key" {
  type        = string
  default     = ""
  description = "Set via secrets.local.tfvars (gitignored), never committed."
}

variable "embeddings_api_key" {
  type        = string
  default     = ""
  description = "Optional; set via secrets.local.tfvars."
}

variable "cors_origins" {
  type        = string
  default     = ""
  description = "Comma-separated origins. Fill in the deployed frontend URL after the first apply (runbook Phase 2)."
}

variable "backend_host" {
  type        = string
  default     = ""
  description = "Public URL of the backend container app for the nginx /api proxy. Fill in after the first apply."
}

module "loete" {
  source                 = "../modules/stack"
  environment            = "test"
  image_repository       = "loete-app/loete"
  spring_profiles_active = "prod,testdata"
  cors_origins           = var.cors_origins
  backend_host           = var.backend_host
  ticketmaster_api_key   = var.ticketmaster_api_key
  embeddings_api_key     = var.embeddings_api_key

  # gh-loete-oidc in rg-loete-azureops (docs Phase 0.3). Note this tenant reports a principalId
  # distinct from the clientId — role grants and access policies must use the principalId.
  ci_principal_id = "6b2cb04b-dd72-4b7e-9e5a-7c313668c4b0"
  ci_tenant_id    = "3df5f070-dcc8-405e-8b86-e61259ba678e"
}

output "frontend_app_name" {
  value = module.loete.frontend_app_name
}

output "backend_app_name" {
  value = module.loete.backend_app_name
}

# Public Container Apps endpoints; print with `just azure-output` after the first apply.
output "backend_fqdn" {
  value = module.loete.backend_fqdn
}

output "frontend_fqdn" {
  value = module.loete.frontend_fqdn
}

variable "environment" {
  type        = string
  description = "Environment name; suffixes every resource (test / prod)."
}

variable "location" {
  type        = string
  default     = "germanywestcentral"
  description = "Azure region. Student subscriptions restrict to 'best available regions'; pick any allowed one and update the bucket names in the workflows/justfile if needed."
}

variable "image_repository" {
  type        = string
  description = "Lowercase ghcr.io owner/repo, e.g. loete-app/loete. Images are consumed as :latest."
}

variable "spring_profiles_active" {
  type        = string
  description = "Backend profiles. test uses prod,testdata (seeds demo events); production uses prod."
}

variable "cors_origins" {
  type        = string
  default     = ""
  description = "Comma-separated allowed origins for the backend (CORS_ORIGINS). See docs/Azure-Deployment.md."
}

variable "backend_host" {
  type        = string
  default     = ""
  description = "Public URL of the backend container app, used by the frontend nginx /api proxy. Fill in after the first apply."
}

variable "ci_principal_id" {
  type        = string
  default     = null
  description = "Object ID of the CI managed identity (gh-loete-oidc). When set, Terraform grants it get/list on Key Vault secrets directly, so no RBAC data-plane role is needed."
}

variable "ci_tenant_id" {
  type        = string
  default     = null
  description = "Tenant ID matching ci_principal_id (Key Vault access policies require both)."
}

variable "ticketmaster_api_key" {
  type        = string
  default     = ""
  description = "Ticketmaster Discovery API key. Supply via secrets.local.tfvars (never committed)."
}

variable "embeddings_api_key" {
  type        = string
  default     = ""
  description = "OpenRouter embeddings API key. Optional; supply via secrets.local.tfvars."
}

variable "vibe_search_enabled" {
  type        = bool
  default     = false
  description = "Enable pgvector-backed vibe search. Keep false until an embeddings key is configured."
}

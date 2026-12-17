variable "location" {
  type        = string
  description = "Primary Azure region for Level 0 platform foundations."
  default     = "southeastasia"
}

variable "environment" {
  type        = string
  description = "Bootstrap environment identifier."
  default     = "global"
}

variable "cost_center" {
  type    = string
  default = "CC-PLATFORM-L0"
}

variable "storage_account_name" {
  type        = string
  description = "Globally unique Storage Account name for remote Terraform state."
}

variable "state_container_name" {
  type    = string
  default = "tfstate"
}

variable "federated_issuer" {
  type        = string
  description = "OIDC issuer URL for GitHub Actions or Azure DevOps WIF."
  default     = "https://token.actions.githubusercontent.com"
}

variable "federated_subject" {
  type        = string
  description = "OIDC subject claim bound to deployment Managed Identity."
}

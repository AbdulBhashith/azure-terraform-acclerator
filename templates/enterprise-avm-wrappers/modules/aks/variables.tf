variable "name" {
  type        = string
  description = "Enterprise-compliant AKS cluster name."
}

variable "location" {
  type        = string
  description = "Approved Azure physical region."
}

variable "resource_group_id" {
  type        = string
  description = "Target Resource Group ARM ID."
}

variable "subnet_id" {
  type        = string
  description = "Subnet ID for AKS system node pool."
  default     = null
}

variable "log_analytics_workspace_id" {
  type        = string
  description = "Log Analytics workspace ARM ID for diagnostic settings."
  default     = null
}

variable "kubernetes_version" {
  type    = string
  default = "1.30"
}

variable "sku_tier" {
  type    = string
  default = "Standard"
}

variable "system_node_vm_size" {
  type    = string
  default = "Standard_D4s_v5"
}

variable "system_node_count" {
  type    = number
  default = 3
}

variable "private_cluster_enabled" {
  type    = bool
  default = true
}

variable "network_plugin" {
  type    = string
  default = "azure"
}

variable "azure_policy_enabled" {
  type    = bool
  default = true
}

variable "oidc_issuer_enabled" {
  type    = bool
  default = true
}

variable "tags" {
  type    = map(string)
  default = {}
}

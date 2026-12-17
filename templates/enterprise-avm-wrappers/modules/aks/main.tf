terraform {
  required_version = ">= 1.13.0, < 2.0.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = ">= 4.0.0, < 5.0.0"
    }
  }
}

locals {
  mandatory_tags = merge(
    {
      managed_by = "terraform"
    },
    var.tags
  )
}

module "aks" {
  source  = "Azure/avm-res-containerservice-managedcluster/azurerm"
  version = "0.11.0"

  name                      = var.name
  location                  = var.location
  parent_id                 = var.resource_group_id
  kubernetes_version        = var.kubernetes_version
  sku_tier                  = var.sku_tier
  private_cluster_enabled   = var.private_cluster_enabled
  oidc_issuer_enabled       = var.oidc_issuer_enabled
  workload_identity_enabled = var.oidc_issuer_enabled
  local_account_disabled    = true

  managed_identities = {
    system_assigned = true
  }

  default_node_pool = {
    name                 = "system"
    vm_size              = var.system_node_vm_size
    node_count           = var.system_node_count
    vnet_subnet_id       = var.subnet_id
    orchestrator_version = var.kubernetes_version
  }

  network_profile = {
    network_plugin = var.network_plugin
    network_policy = "azure"
  }

  azure_policy_enabled = var.azure_policy_enabled

  diagnostic_settings = var.log_analytics_workspace_id != null ? {
    default = {
      name                  = "diag-${var.name}"
      workspace_resource_id = var.log_analytics_workspace_id
    }
  } : {}

  tags = local.mandatory_tags
}

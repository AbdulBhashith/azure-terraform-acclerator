terraform {
  required_version = ">= 1.13.0, < 2.0.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = ">= 4.0.0, < 5.0.0"
    }
  }
}

module "vnet" {
  source  = "Azure/avm-res-network-virtualnetwork/azurerm"
  version = "0.23.0"

  name          = var.name
  location      = var.location
  parent_id     = var.resource_group_id
  address_space = var.address_space

  subnets = {
    workload = {
      name             = "snet-workload"
      address_prefixes = [var.default_subnet_prefix]
    }
    private_endpoints = {
      name                              = "snet-private-endpoints"
      address_prefixes                  = [var.private_endpoint_subnet_prefix]
      private_endpoint_network_policies = "Disabled"
    }
  }

  diagnostic_settings = var.log_analytics_workspace_id != null ? {
    default = {
      name                  = "diag-${var.name}"
      workspace_resource_id = var.log_analytics_workspace_id
    }
  } : {}

  tags = merge({ managed_by = "terraform" }, var.tags)
}

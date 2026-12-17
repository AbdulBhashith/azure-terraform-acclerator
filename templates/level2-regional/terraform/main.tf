locals {
  mandatory_tags = {
    application        = "regional-hub-network"
    environment        = "prd"
    region             = var.region
    landing_zone_level = "level2"
    managed_by         = "terraform"
    cost_center        = var.cost_center
  }
}

resource "azurerm_resource_group" "network" {
  name     = "rg-level2-network-${var.region}"
  location = var.location
  tags     = local.mandatory_tags
}

module "log_analytics" {
  source  = "Azure/avm-res-operationalinsights-workspace/azurerm"
  version = "0.8.0"

  name                = "log-level2-network-${var.region}"
  location            = var.location
  resource_group_name = azurerm_resource_group.network.name
  sku                 = "PerGB2018"
  retention_in_days   = 90
  tags                = local.mandatory_tags
}

module "nsg_shared" {
  source  = "Azure/avm-res-network-networksecuritygroup/azurerm"
  version = "0.7.0"

  name                = "nsg-level2-shared-${var.region}"
  location            = var.location
  resource_group_name = azurerm_resource_group.network.name
  tags                = local.mandatory_tags
}

module "hub_route_table" {
  source  = "Azure/avm-res-network-routetable/azurerm"
  version = "0.7.0"

  name                = "rt-level2-hub-${var.region}"
  location            = var.location
  resource_group_name = azurerm_resource_group.network.name
  tags                = local.mandatory_tags
}

module "hub_vnet" {
  source  = "Azure/avm-res-network-virtualnetwork/azurerm"
  version = "0.23.0"

  name          = "vnet-level2-hub-${var.region}"
  location      = var.location
  parent_id     = azurerm_resource_group.network.id
  address_space = var.hub_address_space

  subnets = {
    firewall = {
      name             = "AzureFirewallSubnet"
      address_prefixes = [cidrsubnet(var.hub_address_space[0], 10, 0)]
    }
    gateway = {
      name             = "GatewaySubnet"
      address_prefixes = [cidrsubnet(var.hub_address_space[0], 10, 1)]
    }
    shared_services = {
      name             = "snet-shared-services"
      address_prefixes = [cidrsubnet(var.hub_address_space[0], 8, 2)]
      network_security_group = {
        id = module.nsg_shared.resource_id
      }
      route_table = {
        id = module.hub_route_table.resource_id
      }
    }
  }

  diagnostic_settings = {
    default = {
      name                  = "diag-hub-${var.region}"
      workspace_resource_id = module.log_analytics.resource_id
    }
  }

  tags = local.mandatory_tags
}

module "private_dns_blob" {
  source  = "Azure/avm-res-network-privatednszone/azurerm"
  version = "0.6.0"

  domain_name = "privatelink.blob.core.windows.net"
  parent_id   = azurerm_resource_group.network.id

  virtual_network_links = {
    hub = {
      vnetlinkname = "link-hub-${var.region}"
      vnetid       = module.hub_vnet.resource_id
    }
  }

  tags = local.mandatory_tags
}

module "private_dns_openai" {
  source  = "Azure/avm-res-network-privatednszone/azurerm"
  version = "0.6.0"

  domain_name = "privatelink.openai.azure.com"
  parent_id   = azurerm_resource_group.network.id

  virtual_network_links = {
    hub = {
      vnetlinkname = "link-hub-openai-${var.region}"
      vnetid       = module.hub_vnet.resource_id
    }
  }

  tags = local.mandatory_tags
}

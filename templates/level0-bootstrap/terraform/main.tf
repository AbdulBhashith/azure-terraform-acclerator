data "azurerm_client_config" "current" {}

locals {
  mandatory_tags = {
    application        = "platform-bootstrap"
    environment        = var.environment
    region             = "global"
    landing_zone_level = "level0"
    managed_by         = "terraform"
    cost_center        = var.cost_center
  }
}

resource "azurerm_resource_group" "bootstrap" {
  name     = "rg-level0-bootstrap-${var.location}"
  location = var.location
  tags     = local.mandatory_tags
}

module "log_analytics" {
  source  = "Azure/avm-res-operationalinsights-workspace/azurerm"
  version = "0.8.0"

  name                = "log-level0-bootstrap-global"
  location            = var.location
  resource_group_name = azurerm_resource_group.bootstrap.name
  sku                 = "PerGB2018"
  retention_in_days   = 90
  tags                = local.mandatory_tags
}

module "key_vault" {
  source  = "Azure/avm-res-keyvault-vault/azurerm"
  version = "0.13.2"

  name                          = "kv-l0-bootstrap-global"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.bootstrap.name
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = "standard"
  purge_protection_enabled      = true
  soft_delete_retention_days    = 90
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}

module "tfstate_storage" {
  source  = "Azure/avm-res-storage-storageaccount/azurerm"
  version = "0.11.2"

  name                            = var.storage_account_name
  location                        = var.location
  resource_group_name             = azurerm_resource_group.bootstrap.name
  account_tier                    = "Standard"
  account_replication_type        = "GZRS"
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  shared_access_key_enabled       = false
  allow_nested_items_to_be_public = false

  blob_properties = {
    versioning_enabled = true
    delete_retention_policy = {
      days = 30
    }
    container_delete_retention_policy = {
      days = 30
    }
  }

  containers = {
    tfstate = {
      name          = var.state_container_name
      public_access = "None"
    }
  }

  tags = local.mandatory_tags
}

module "deployment_identity" {
  source  = "Azure/avm-res-managedidentity-userassignedidentity/azurerm"
  version = "0.6.0"

  name                = "uami-level0-deploy-global"
  location            = var.location
  resource_group_name = azurerm_resource_group.bootstrap.name

  federated_identity_credentials = {
    ci_federation = {
      name     = "fic-platform-pipeline"
      audience = ["api://AzureADTokenExchange"]
      issuer   = var.federated_issuer
      subject  = var.federated_subject
    }
  }

  tags = local.mandatory_tags
}

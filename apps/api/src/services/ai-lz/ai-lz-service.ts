import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import {
  deriveAllEnterpriseNames,
  isApprovedLocationForRegion,
  REGION_AZURE_LOCATIONS,
  type RegionalZone
} from "@tfai/shared";
import { resolveRepoRoot } from "../catalog/catalog-service.js";
import { generateRepositoryAzurePipelineYaml } from "../pipeline/pipeline-generator.js";

export interface AiBaselinesConfig {
  baselines: Array<Record<string, unknown>>;
  approvedModelsByRegion: Record<RegionalZone, string[]>;
}

export function loadAiLandingZoneBaselines(): AiBaselinesConfig {
  const root = resolveRepoRoot();
  const file = path.join(root, "catalog", "ai-landing-zones", "baselines.yaml");
  if (!fs.existsSync(file)) {
    return {
      baselines: [],
      approvedModelsByRegion: {
        americas: ["gpt-4o", "gpt-4o-mini"],
        asia: ["gpt-4o", "gpt-4o-mini"],
        australia: ["gpt-4o", "gpt-4o-mini"]
      }
    };
  }
  return yaml.load(fs.readFileSync(file, "utf8")) as AiBaselinesConfig;
}

export interface GatewayIntegrationValidationInput {
  workloadRegion: RegionalZone;
  primaryGatewayRegion: RegionalZone;
  failoverGatewayRegion?: RegionalZone | null;
  approveCrossRegionFailover?: boolean;
  crossRegionResidencyApproved?: boolean;
  requestedModels: string[];
}

export function validateGatewayIntegration(input: GatewayIntegrationValidationInput): {
  valid: boolean;
  primaryGatewayRepo: string;
  failoverGatewayRepo: string | null;
  checks: Array<{ rule: string; passed: boolean; message: string }>;
} {
  const baselines = loadAiLandingZoneBaselines();
  const checks: Array<{ rule: string; passed: boolean; message: string }> = [];

  const sameRegionPrimary = input.workloadRegion === input.primaryGatewayRegion;
  checks.push({
    rule: "regional-gateway-affinity",
    passed: sameRegionPrimary,
    message: sameRegionPrimary
      ? `Workload in '${input.workloadRegion}' connects to matching regional gateway 'azure-platform-ai-gateway-${input.primaryGatewayRegion}'`
      : `Residency violation: workload in '${input.workloadRegion}' must use regional gateway '${input.workloadRegion}', not '${input.primaryGatewayRegion}'.`
  });

  const regionalModels = baselines.approvedModelsByRegion[input.primaryGatewayRegion] ?? [];
  const missingModels = input.requestedModels.filter((m) => !regionalModels.includes(m));
  checks.push({
    rule: "regional-model-availability",
    passed: missingModels.length === 0,
    message:
      missingModels.length === 0
        ? `Requested models [${input.requestedModels.join(", ")}] are approved in '${input.primaryGatewayRegion}'`
        : `Models [${missingModels.join(", ")}] are not approved/available in '${input.primaryGatewayRegion}'.`
  });

  let failoverRepo: string | null = null;
  if (input.failoverGatewayRegion) {
    if (input.failoverGatewayRegion === input.workloadRegion) {
      checks.push({
        rule: "cross-region-failover-distinct",
        passed: false,
        message: "Failover gateway region must differ from primary region."
      });
    } else {
      const optedIn = Boolean(input.approveCrossRegionFailover && input.crossRegionResidencyApproved);
      const failoverModels = baselines.approvedModelsByRegion[input.failoverGatewayRegion] ?? [];
      const failoverMissing = input.requestedModels.filter((m) => !failoverModels.includes(m));
      const failoverOk = optedIn && failoverMissing.length === 0;
      checks.push({
        rule: "explicit-cross-region-failover",
        passed: failoverOk,
        message: failoverOk
          ? `Approved failover to 'azure-platform-ai-gateway-${input.failoverGatewayRegion}' verified (no automatic unapproved routing).`
          : `Cross-region failover to '${input.failoverGatewayRegion}' requires explicit residency & failover opt-in and matching model availability.`
      });
      failoverRepo = `azure-platform-ai-gateway-${input.failoverGatewayRegion}`;
    }
  }

  return {
    valid: checks.every((c) => c.passed),
    primaryGatewayRepo: `azure-platform-ai-gateway-${input.primaryGatewayRegion}`,
    failoverGatewayRepo: failoverRepo,
    checks
  };
}

export function synthesizeRegionalAiGateway(params: {
  region: RegionalZone;
  azureLocation: string;
  environment?: string;
  apimSku: "Developer_1" | "StandardV2_1" | "Premium_1" | "PremiumV2_1";
  vnetMode: "Internal" | "External";
  tokensPerMinuteQuota: number;
  approvedModels: string[];
  costCenter: string;
}) {
  if (!isApprovedLocationForRegion(params.region, params.azureLocation)) {
    throw new Error(`Azure location '${params.azureLocation}' is not approved for '${params.region}'`);
  }
  const env = (params.environment || "prd").toLowerCase();
  const names = deriveAllEnterpriseNames({
    level: "platform_ai_gateway",
    region: params.region,
    environment: env
  });
  const loc = params.azureLocation.toLowerCase();

  const versionsTf = `terraform {
  required_version = ">= 1.13.0, < 2.0.0"

  backend "azurerm" {
    use_azuread_auth = true
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "= 4.81.0"
    }
    azapi = {
      source  = "Azure/azapi"
      version = "= 2.13.0"
    }
  }
}

provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy    = false
      recover_soft_deleted_key_vaults = true
    }
  }
}

provider "azapi" {}
`;

  const variablesTf = `variable "region" {
  type = string
}

variable "location" {
  type = string
}

variable "environment" {
  type    = string
  default = "prd"
}

variable "apim_sku_name" {
  type    = string
  default = "StandardV2_1"
}

variable "virtual_network_type" {
  type    = string
  default = "Internal"
}

variable "tokens_per_minute_quota" {
  type    = number
  default = 100000
}

variable "approved_models" {
  type    = list(string)
  default = ["gpt-4o", "gpt-4o-mini"]
}

variable "cost_center" {
  type = string
}
`;

  const mainTf = `# Reference Baseline: Azure/terraform-ai-gateway-landing-zone (v1.0.3, MIT)
# Shared Regional Platform Service - Independent Repository & State

data "azurerm_client_config" "current" {}

locals {
  name_prefix = "aigw-\${var.region}-\${var.environment}"
  mandatory_tags = {
    application        = "platform-ai-gateway"
    environment        = var.environment
    region             = var.region
    landing_zone_level = "platform_ai_gateway"
    managed_by         = "terraform"
    cost_center        = var.cost_center
    reference_baseline = "Azure/terraform-ai-gateway-landing-zone@v1.0.3"
  }
}

resource "azurerm_resource_group" "gateway" {
  name     = "rg-\${local.name_prefix}"
  location = var.location
  tags     = local.mandatory_tags
}

module "log_analytics" {
  source  = "Azure/avm-res-operationalinsights-workspace/azurerm"
  version = "0.8.0"

  name                = "log-\${local.name_prefix}"
  location            = var.location
  resource_group_name = azurerm_resource_group.gateway.name
  sku                 = "PerGB2018"
  retention_in_days   = 90
  tags                = local.mandatory_tags
}

module "key_vault" {
  source  = "Azure/avm-res-keyvault-vault/azurerm"
  version = "0.13.2"

  name                          = "kv-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.gateway.name
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = "standard"
  purge_protection_enabled      = true
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}

module "cosmosdb_usage" {
  source  = "Azure/avm-res-documentdb-databaseaccount/azurerm"
  version = "0.13.0"

  name                          = "cosmos-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.gateway.name
  local_authentication_disabled = true
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}

module "foundry_backend" {
  source  = "Azure/avm-res-cognitiveservices-account/azurerm"
  version = "0.15.0"

  name                          = "ai-gw-\${var.region}-\${var.environment}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.gateway.name
  kind                          = "AIServices"
  sku_name                      = "S0"
  local_auth_enabled            = false
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}

module "apim_gateway" {
  source  = "Azure/avm-res-apimanagement-service/azurerm"
  version = "0.10.0"

  name                 = "apim-\${local.name_prefix}"
  location             = var.location
  resource_group_name  = azurerm_resource_group.gateway.name
  publisher_name       = "Enterprise AI Platform"
  publisher_email      = "ai-platform@enterprise.local"
  sku_name             = var.apim_sku_name
  virtual_network_type = var.virtual_network_type

  managed_identities = {
    system_assigned = true
  }

  diagnostic_settings = {
    default = {
      name                  = "diag-apim-\${local.name_prefix}"
      workspace_resource_id = module.log_analytics.resource_id
    }
  }

  tags = local.mandatory_tags
}
`;

  const policyTf = `# LLM Token Quota, Rate Limiting & Cost Attribution Policy Fragment
resource "azurerm_api_management_policy_fragment" "llm_token_controls" {
  api_management_id = module.apim_gateway.resource_id
  name              = "llm-token-and-cost-attribution"
  format            = "rawxml"
  value             = <<-XML
    <fragment>
      <validate-azure-ad-token tenant-id="\${data.azurerm_client_config.current.tenant_id}" failed-validation-httpcode="401" />
      <azure-openai-token-limit counter-key="@(context.Request.Headers.GetValueOrDefault("x-app-id","unknown"))" tokens-per-minute="\${var.tokens_per_minute_quota}" estimate-prompt-tokens="true" remaining-tokens-header-name="x-remaining-tokens" />
      <azure-openai-emit-token-metric namespace="EnterpriseAIGateway">
        <dimension name="Application" value="@(context.Request.Headers.GetValueOrDefault("x-app-id","unknown"))" />
        <dimension name="CostCenter" value="@(context.Request.Headers.GetValueOrDefault("x-cost-center","unassigned"))" />
        <dimension name="Region" value="${params.region}" />
      </azure-openai-emit-token-metric>
    </fragment>
  XML
}
`;

  const outputsTf = `output "apim_name" {
  value = "apim-\${local.name_prefix}"
}

output "apim_gateway_url" {
  value = try(module.apim_gateway.resource.gateway_url, null)
}

output "apim_private_ip_addresses" {
  value = try(module.apim_gateway.resource.private_ip_addresses, [])
}

output "foundry_endpoint" {
  value = try(module.foundry_backend.resource.endpoint, null)
}

output "log_analytics_workspace_id" {
  value = module.log_analytics.resource_id
}
`;

  const tfvars = [
    `region                  = ${JSON.stringify(params.region)}`,
    `location                = ${JSON.stringify(loc)}`,
    `environment             = ${JSON.stringify(env)}`,
    `apim_sku_name           = ${JSON.stringify(params.apimSku)}`,
    `virtual_network_type    = ${JSON.stringify(params.vnetMode)}`,
    `tokens_per_minute_quota = ${params.tokensPerMinuteQuota}`,
    `approved_models         = ${JSON.stringify(params.approvedModels)}`,
    `cost_center             = ${JSON.stringify(params.costCenter)}`
  ].join("\n") + "\n";

  const pipeline = generateRepositoryAzurePipelineYaml({
    level: "platform_ai_gateway",
    region: params.region,
    environments: [env],
    moduleStackPath: "stacks/ai-gateway"
  });

  const aiGatewayTf = [versionsTf, variablesTf, mainTf, outputsTf].join("\n");

  return {
    derivedNames: names,
    referencedModuleSource: "azure-shared-avm-enterprise-modules//stacks/ai-gateway/ai_gateway.tf",
    referencedModuleFiles: {
      "ai_gateway.tf": aiGatewayTf,
      "gateway_policies.tf": policyTf
    },
    files: {
      [`environments/${env}/ai_gateway.tfvars`]:
        `# Target Repo: azure-platform-ai-gateway-${params.region} (.tfvars only; .tf lives in azure-shared-avm-enterprise-modules/stacks/ai-gateway)\n` +
        tfvars,
      "pipelines/azure-pipelines.yml": pipeline.yamlContent,
      "README.md": `# ${names.repositoryName}\n\nConfiguration-only Shared Regional AI Gateway (${params.region}) referencing \`azure-shared-avm-enterprise-modules//stacks/ai-gateway\` and \`Azure/terraform-ai-gateway-landing-zone@v1.0.3\` (MIT).\n`
    }
  };
}

export function synthesizeAgentLandingZone(params: {
  application: string;
  region: RegionalZone;
  azureLocation: string;
  environment: string;
  deploymentMode: "ailz-integrated" | "standalone";
  computeRuntime: "container-apps" | "aks" | "foundry-hosted";
  deploySearchService: boolean;
  deployCosmosDb: boolean;
  deployPostgresql: boolean;
  primaryGatewayRegion: RegionalZone;
  failoverGatewayRegion?: RegionalZone | null;
  approveCrossRegionFailover?: boolean;
  crossRegionResidencyApproved?: boolean;
  requestedModels: string[];
  costCenter: string;
}) {
  if (!isApprovedLocationForRegion(params.region, params.azureLocation)) {
    throw new Error(`Azure location '${params.azureLocation}' is not approved for '${params.region}'`);
  }
  const gwCheck = validateGatewayIntegration({
    workloadRegion: params.region,
    primaryGatewayRegion: params.primaryGatewayRegion,
    failoverGatewayRegion: params.failoverGatewayRegion,
    approveCrossRegionFailover: params.approveCrossRegionFailover,
    crossRegionResidencyApproved: params.crossRegionResidencyApproved,
    requestedModels: params.requestedModels
  });
  if (!gwCheck.valid) {
    const failed = gwCheck.checks.filter((c) => !c.passed).map((c) => c.message);
    throw new Error(`AI Gateway validation failed: ${failed.join("; ")}`);
  }

  const env = params.environment.toLowerCase();
  const appSlug = params.application.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const names = deriveAllEnterpriseNames({
    level: "level3",
    workloadKind: "ai-agent",
    application: appSlug,
    region: params.region,
    environment: env
  });

  const versionsTf = `terraform {
  required_version = ">= 1.13.0, < 2.0.0"

  backend "azurerm" {
    use_azuread_auth = true
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "= 4.81.0"
    }
    azapi = {
      source  = "Azure/azapi"
      version = "= 2.13.0"
    }
  }
}

provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy    = false
      recover_soft_deleted_key_vaults = true
    }
  }
}

provider "azapi" {}
`;

  const variablesTf = `variable "application" { type = string }
variable "region" { type = string }
variable "location" { type = string }
variable "environment" { type = string }
variable "deployment_mode" { type = string }
variable "cost_center" { type = string }
variable "ai_gateway_endpoint" {
  type        = string
  description = "Regional AI Gateway APIM URL (${gwCheck.primaryGatewayRepo})."
  default     = ""
}
variable "failover_ai_gateway_endpoint" {
  type        = string
  description = "Optional explicitly approved failover AI Gateway URL (${gwCheck.failoverGatewayRepo ?? "none"})."
  default     = ""
}
`;

  const computeBlock =
    params.computeRuntime === "aks"
      ? `module "aks_agent_host" {
  source  = "Azure/avm-res-containerservice-managedcluster/azurerm"
  version = "0.11.0"

  name                      = "aks-\${local.name_prefix}"
  location                  = var.location
  parent_id                 = azurerm_resource_group.workload.id
  kubernetes_version        = "1.30"
  private_cluster_enabled   = true
  oidc_issuer_enabled       = true
  workload_identity_enabled = true
  local_account_disabled    = true
  managed_identities        = { system_assigned = true }
  default_node_pool         = { name = "system", vm_size = "Standard_D4s_v5", node_count = 3 }
  tags                      = local.mandatory_tags
}`
      : params.computeRuntime === "container-apps"
        ? `module "container_app_env" {
  source  = "Azure/avm-res-app-managedenvironment/azurerm"
  version = "0.6.0"

  name                         = "cae-\${local.name_prefix}"
  location                     = var.location
  resource_group_name          = azurerm_resource_group.workload.name
  internal_load_balancer_enabled = true
  log_analytics_workspace_resource_id = module.log_analytics.resource_id
  tags                         = local.mandatory_tags
}

module "agent_container_app" {
  source  = "Azure/avm-res-app-containerapp/azurerm"
  version = "0.10.0"

  name                         = "ca-agent-\${local.name_prefix}"
  resource_group_name          = azurerm_resource_group.workload.name
  container_app_environment_id = module.container_app_env.resource_id
  managed_identities           = { system_assigned = true }
  tags                         = local.mandatory_tags
}`
        : `# Foundry Hosted Agent Service runtime selected (serverless managed execution)`;

  const searchBlock = params.deploySearchService
    ? `\nmodule "ai_search" {
  source  = "Azure/avm-res-search-searchservice/azurerm"
  version = "0.4.0"

  name                          = "srch-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  sku                           = "standard"
  local_authentication_enabled  = false
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}`
    : "";

  const cosmosBlock = params.deployCosmosDb
    ? `\nmodule "cosmosdb" {
  source  = "Azure/avm-res-documentdb-databaseaccount/azurerm"
  version = "0.13.0"

  name                          = "cosmos-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  local_authentication_disabled = true
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}`
    : "";

  const pgBlock = params.deployPostgresql
    ? `\nmodule "postgresql" {
  source  = "Azure/avm-res-dbforpostgresql-flexibleserver/azurerm"
  version = "0.3.0"

  name                          = "psql-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  sku_name                      = "GP_Standard_D2ds_v4"
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}`
    : "";

  const mainTf = `# Reference Baseline: Azure/agent-landing-zone (v7.6.0, MIT)
data "azurerm_client_config" "current" {}

locals {
  name_prefix = "\${var.application}-\${var.region}-\${var.environment}"
  mandatory_tags = {
    application         = var.application
    environment         = var.environment
    region              = var.region
    landing_zone_level  = "level3"
    workload_kind       = "ai-agent"
    deployment_mode     = var.deployment_mode
    primary_ai_gateway  = ${JSON.stringify(gwCheck.primaryGatewayRepo)}
    failover_ai_gateway = ${JSON.stringify(gwCheck.failoverGatewayRepo ?? "none")}
    managed_by          = "terraform"
    cost_center         = var.cost_center
  }
}

resource "azurerm_resource_group" "workload" {
  name     = "rg-\${local.name_prefix}"
  location = var.location
  tags     = local.mandatory_tags
}

module "log_analytics" {
  source  = "Azure/avm-res-operationalinsights-workspace/azurerm"
  version = "0.8.0"

  name                = "log-\${local.name_prefix}"
  location            = var.location
  resource_group_name = azurerm_resource_group.workload.name
  sku                 = "PerGB2018"
  retention_in_days   = 90
  tags                = local.mandatory_tags
}

module "vnet" {
  source  = "Azure/avm-res-network-virtualnetwork/azurerm"
  version = "0.23.0"

  name          = "vnet-\${local.name_prefix}"
  location      = var.location
  parent_id     = azurerm_resource_group.workload.id
  address_space = ["10.50.0.0/20"]
  tags          = local.mandatory_tags
}

module "key_vault" {
  source  = "Azure/avm-res-keyvault-vault/azurerm"
  version = "0.13.2"

  name                          = "kv-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = "standard"
  purge_protection_enabled      = true
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}

module "storage_account" {
  source  = "Azure/avm-res-storage-storageaccount/azurerm"
  version = "0.11.2"

  name                            = replace("st\${var.application}\${var.region}\${var.environment}", "-", "")
  location                        = var.location
  resource_group_name             = azurerm_resource_group.workload.name
  account_tier                    = "Standard"
  account_replication_type        = "ZRS"
  min_tls_version                 = "TLS1_2"
  shared_access_key_enabled       = false
  public_network_access_enabled   = false
  allow_nested_items_to_be_public = false
  tags                            = local.mandatory_tags
}

module "foundry" {
  source  = "Azure/avm-res-cognitiveservices-account/azurerm"
  version = "0.15.0"

  name                          = "aif-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  kind                          = "AIServices"
  sku_name                      = "S0"
  local_auth_enabled            = false
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}

${computeBlock}
${searchBlock}
${cosmosBlock}
${pgBlock}
`;

  const outputsTf = `output "foundry_endpoint" {
  value = try(module.foundry.resource.endpoint, null)
}

output "key_vault_uri" {
  value = try(module.key_vault.resource.vault_uri, null)
}

output "primary_ai_gateway_repo" {
  value = ${JSON.stringify(gwCheck.primaryGatewayRepo)}
}
`;

  const tfvars = [
    `application     = ${JSON.stringify(appSlug)}`,
    `region          = ${JSON.stringify(params.region)}`,
    `location        = ${JSON.stringify(params.azureLocation.toLowerCase())}`,
    `environment     = ${JSON.stringify(env)}`,
    `deployment_mode = ${JSON.stringify(params.deploymentMode)}`,
    `cost_center     = ${JSON.stringify(params.costCenter)}`
  ].join("\n") + "\n";

  const pipeline = generateRepositoryAzurePipelineYaml({
    level: "level3",
    workloadKind: "ai-agent",
    application: appSlug,
    region: params.region,
    environments: ["dev", "uat", "prd"],
    moduleStackPath: "stacks/ai-agent"
  });

  const agentLzTf = [versionsTf, variablesTf, mainTf, outputsTf].join("\n");

  return {
    derivedNames: names,
    gatewayValidation: gwCheck,
    referencedModuleSource: "azure-shared-avm-enterprise-modules//stacks/ai-agent/agent_landing_zone.tf",
    referencedModuleFiles: {
      "agent_landing_zone.tf": agentLzTf
    },
    files: {
      [`environments/${env}/agent_landing_zone.tfvars`]:
        `# Level 3 AI Agent Landing Zone (.tfvars only; no .tf files stored in Level 3)\n` +
        tfvars,
      "pipelines/azure-pipelines.yml": pipeline.yamlContent,
      "README.md": `# ${names.repositoryName}\n\nConfiguration-only AI Agent Landing Zone (${params.deploymentMode}) referencing \`azure-shared-avm-enterprise-modules//stacks/ai-agent\` and \`${gwCheck.primaryGatewayRepo}\`.\n`
    }
  };
}

export function synthesizeTraditionalAiWorkload(params: {
  application: string;
  workloadKind: "ai-ml" | "ai-rag";
  pattern: "aiml_ptn" | "composable_avm";
  region: RegionalZone;
  azureLocation: string;
  environment: string;
  includeAzureMl: boolean;
  includeFoundry: boolean;
  includeAiSearch: boolean;
  primaryGatewayRegion: RegionalZone;
  requestedModels: string[];
  costCenter: string;
}) {
  if (!isApprovedLocationForRegion(params.region, params.azureLocation)) {
    throw new Error(`Azure location '${params.azureLocation}' is not approved for '${params.region}'`);
  }
  const gwCheck = validateGatewayIntegration({
    workloadRegion: params.region,
    primaryGatewayRegion: params.primaryGatewayRegion,
    requestedModels: params.requestedModels
  });
  if (!gwCheck.valid) {
    throw new Error(gwCheck.checks.filter((c) => !c.passed).map((c) => c.message).join("; "));
  }

  const env = params.environment.toLowerCase();
  const appSlug = params.application.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const names = deriveAllEnterpriseNames({
    level: "level3",
    workloadKind: params.workloadKind,
    application: appSlug,
    region: params.region,
    environment: env
  });

  const versionsTf = `terraform {
  required_version = ">= 1.13.0, < 2.0.0"

  backend "azurerm" {
    use_azuread_auth = true
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "= 4.81.0"
    }
  }
}

provider "azurerm" {
  features {}
}
`;

  const variablesTf = `variable "application" { type = string }
variable "region" { type = string }
variable "location" { type = string }
variable "environment" { type = string }
variable "cost_center" { type = string }
`;

  const bodyBlocks =
    params.pattern === "aiml_ptn"
      ? `module "aiml_landing_zone" {
  source  = "Azure/avm-ptn-aiml-landing-zone/azurerm"
  version = "0.5.3"

  resource_group_name = azurerm_resource_group.workload.name
  location            = var.location
  vnet_definition = {
    address_space = ["10.60.0.0/20"]
  }
  tags = local.mandatory_tags
}`
      : [
          `module "log_analytics" {
  source  = "Azure/avm-res-operationalinsights-workspace/azurerm"
  version = "0.8.0"

  name                = "log-\${local.name_prefix}"
  location            = var.location
  resource_group_name = azurerm_resource_group.workload.name
  sku                 = "PerGB2018"
  retention_in_days   = 90
  tags                = local.mandatory_tags
}`,
          params.includeAzureMl
            ? `module "azure_ml" {
  source  = "Azure/avm-res-machinelearningservices-workspace/azurerm"
  version = "0.10.0"

  name                          = "mlw-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  hbi_workspace                 = true
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}`
            : "",
          params.includeFoundry
            ? `module "cognitive_foundry" {
  source  = "Azure/avm-res-cognitiveservices-account/azurerm"
  version = "0.15.0"

  name                          = "ai-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  kind                          = "AIServices"
  sku_name                      = "S0"
  local_auth_enabled            = false
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}`
            : "",
          params.includeAiSearch
            ? `module "ai_search" {
  source  = "Azure/avm-res-search-searchservice/azurerm"
  version = "0.4.0"

  name                          = "srch-\${local.name_prefix}"
  location                      = var.location
  resource_group_name           = azurerm_resource_group.workload.name
  sku                           = "standard"
  local_authentication_enabled  = false
  public_network_access_enabled = false
  tags                          = local.mandatory_tags
}`
            : ""
        ]
          .filter(Boolean)
          .join("\n\n");

  const mainTf = `# Traditional Enterprise AI Workload (no forced Agent Landing Zone overhead)
locals {
  name_prefix = "\${var.application}-\${var.region}-\${var.environment}"
  mandatory_tags = {
    application        = var.application
    environment        = var.environment
    region             = var.region
    landing_zone_level = "level3"
    workload_kind      = ${JSON.stringify(params.workloadKind)}
    primary_ai_gateway = ${JSON.stringify(gwCheck.primaryGatewayRepo)}
    managed_by         = "terraform"
    cost_center        = var.cost_center
  }
}

resource "azurerm_resource_group" "workload" {
  name     = "rg-\${local.name_prefix}"
  location = var.location
  tags     = local.mandatory_tags
}

${bodyBlocks}
`;

  const outputsTf = `output "workload_resource_group_id" {
  value = azurerm_resource_group.workload.id
}
`;

  const tfvars = [
    `application = ${JSON.stringify(appSlug)}`,
    `region      = ${JSON.stringify(params.region)}`,
    `location    = ${JSON.stringify(params.azureLocation.toLowerCase())}`,
    `environment = ${JSON.stringify(env)}`,
    `cost_center = ${JSON.stringify(params.costCenter)}`
  ].join("\n") + "\n";

  const pipeline = generateRepositoryAzurePipelineYaml({
    level: "level3",
    workloadKind: params.workloadKind,
    application: appSlug,
    region: params.region,
    environments: ["dev", "uat", "prd"],
    moduleStackPath: "stacks/ai-traditional"
  });

  const traditionalAiTf = [versionsTf, variablesTf, mainTf, outputsTf].join("\n");

  return {
    derivedNames: names,
    gatewayValidation: gwCheck,
    referencedModuleSource:
      "azure-shared-avm-enterprise-modules//stacks/ai-traditional/traditional_ai_workload.tf",
    referencedModuleFiles: {
      "traditional_ai_workload.tf": traditionalAiTf
    },
    files: {
      [`environments/${env}/traditional_ai_workload.tfvars`]:
        `# Level 3 Traditional AI Workload (.tfvars only; no .tf files stored in Level 3)\n` +
        tfvars,
      "pipelines/azure-pipelines.yml": pipeline.yamlContent,
      "README.md": `# ${names.repositoryName}\n\nConfiguration-only Traditional AI Workload (${params.pattern}) referencing \`azure-shared-avm-enterprise-modules//stacks/ai-traditional\` and \`${gwCheck.primaryGatewayRepo}\`.\n`
    }
  };
}

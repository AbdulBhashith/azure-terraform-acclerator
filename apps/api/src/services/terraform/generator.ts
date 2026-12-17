import {
  deriveAllEnterpriseNames,
  isApprovedLocationForRegion,
  type AvmModuleCatalogEntry,
  type GenerateTerraformRequest
} from "@tfai/shared";
import { generateRepositoryAzurePipelineYaml } from "../pipeline/pipeline-generator.js";

function toTfIdent(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
}

function toHclLiteral(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => toHclLiteral(v)).join(", ")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `    ${k} = ${toHclLiteral(v)}`)
      .join("\n");
    return `{\n${entries}\n  }`;
  }
  return "null";
}

function inferTfType(fieldType: string): string {
  switch (fieldType) {
    case "number":
      return "number";
    case "boolean":
      return "bool";
    case "string_array":
      return "list(string)";
    default:
      return "string";
  }
}

export interface SynthesizedTerraformBundle {
  files: Record<string, string>;
  derivedNames: ReturnType<typeof deriveAllEnterpriseNames>;
}

export function synthesizeTerraformBundle(
  moduleEntry: AvmModuleCatalogEntry,
  req: GenerateTerraformRequest
): SynthesizedTerraformBundle {
  if (!isApprovedLocationForRegion(req.region, req.azureLocation)) {
    throw new Error(
      `Azure location '${req.azureLocation}' is not approved for enterprise region '${req.region}'.`
    );
  }

  const derivedNames = deriveAllEnterpriseNames({
    level: req.level,
    region: req.region,
    workloadKind: req.level === "level3" ? req.workloadKind ?? "app" : undefined,
    application: req.application,
    environment: req.environment,
    component: req.component ?? "infrastructure"
  });

  const modIdent = toTfIdent(moduleEntry.catalogKey);
  const appSlug = req.application.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const envSlug = req.environment.trim().toLowerCase();
  const sourceMode = req.sourceMode ?? "official_avm";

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
`;

  const providersTf = `provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy    = false
      recover_soft_deleted_key_vaults = true
    }
  }
}

provider "azapi" {}
`;

  const baseVarsTf = `variable "application" {
  type        = string
  description = "Enterprise application identifier."
}

variable "environment" {
  type        = string
  description = "Target deployment environment (dev, uat, prd, or approved custom)."
}

variable "region" {
  type        = string
  description = "Enterprise Landing Zone region (americas, asia, australia)."
}

variable "location" {
  type        = string
  description = "Approved Azure physical region."
}

variable "cost_center" {
  type        = string
  description = "Enterprise cost attribution code."
}

variable "tags" {
  type        = map(string)
  description = "Additional workload tags merged with mandatory enterprise governance tags."
  default     = {}
}
`;

  const moduleVarLines: string[] = [];
  const tfvarsLines: string[] = [
    `application = ${JSON.stringify(appSlug)}`,
    `environment = ${JSON.stringify(envSlug)}`,
    `region      = ${JSON.stringify(req.region)}`,
    `location    = ${JSON.stringify(req.azureLocation.toLowerCase())}`,
    `cost_center = ${JSON.stringify(req.costCenter)}`
  ];

  const moduleInputAssignments: string[] = [];

  for (const field of moduleEntry.inputsSchema) {
    const varName = `${modIdent}_${toTfIdent(field.name)}`;
    const value =
      req.properties[field.name] !== undefined ? req.properties[field.name] : field.defaultValue;

    moduleVarLines.push(`variable "${varName}" {
  type        = ${inferTfType(field.type)}
  description = ${JSON.stringify(field.description)}
  default     = ${toHclLiteral(field.defaultValue ?? null)}
}`);

    if (value !== undefined) {
      tfvarsLines.push(`${varName} = ${toHclLiteral(value)}`);
    }
    moduleInputAssignments.push(`  ${field.name} = var.${varName}`);
  }

  const variablesTf = `${baseVarsTf}\n${moduleVarLines.join("\n\n")}\n`;

  const foundationBlock = `data "azurerm_client_config" "current" {}

locals {
  name_prefix = "\${var.application}-\${var.region}-\${var.environment}"
  mandatory_tags = merge(
    {
      application        = var.application
      environment        = var.environment
      region             = var.region
      landing_zone_level = ${JSON.stringify(req.level)}
      managed_by         = "terraform"
      cost_center        = var.cost_center
    },
    var.tags
  )
}

resource "azurerm_resource_group" "workload" {
  name     = "rg-\${local.name_prefix}"
  location = var.location
  tags     = local.mandatory_tags
}
`;

  const moduleSourceBlock =
    sourceMode === "enterprise_wrapper"
      ? `  source  = "git::https://dev.azure.com/enterprise/_git/${moduleEntry.enterpriseWrapperPath}"`
      : `  source  = "${moduleEntry.avmSource}"\n  version = "${moduleEntry.pinnedVersion}"`;

  const resourceNamePrefix = modIdent.replace(/_/g, "-");
  const resourceNameExpr =
    moduleEntry.catalogKey === "storage-account" || moduleEntry.catalogKey === "acr"
      ? `replace("${resourceNamePrefix}\${var.application}\${var.region}\${var.environment}", "-", "")`
      : `"${resourceNamePrefix}-\${local.name_prefix}"`;

  const extraAttrs = buildResourceSpecificHclAttrs(moduleEntry.catalogKey, modIdent, sourceMode);

  const moduleBlock = `module "${modIdent}" {
${moduleSourceBlock}

  name                = ${resourceNameExpr}
  location            = var.location
${moduleEntry.catalogKey === "aks" || moduleEntry.catalogKey === "vnet" ? "  parent_id           = azurerm_resource_group.workload.id" : "  resource_group_name = azurerm_resource_group.workload.name"}
${extraAttrs}
  tags = local.mandatory_tags
}
`;

  const mainTf = `${foundationBlock}\n${moduleBlock}`;

  const outputsTf =
    moduleEntry.outputs.length > 0
      ? moduleEntry.outputs
          .map(
            (o) => `output "${toTfIdent(o.name)}" {
  description = ${JSON.stringify(o.description)}
  value       = try(module.${modIdent}.resource_id, null)
}`
          )
          .join("\n\n") + "\n"
      : `output "workload_resource_group_id" {
  description = "Workload Resource Group ARM ID"
  value       = azurerm_resource_group.workload.id
}
`;

  const tfvarsPath = `environments/${envSlug}/terraform.tfvars`;
  const stateKeyTemplate = derivedNames.stateKey.replace(`/${envSlug}/`, "/<env>/");
  const readmeMd = `# ${derivedNames.repositoryName}

Generated by **Enterprise Azure Terraform Automation Platform** using official pinned AVM modules.

- **Landing Zone Level**: \`${req.level}\`
- **Region**: \`${req.region}\` (\`${req.azureLocation}\`)
- **State Key Pattern**: \`${stateKeyTemplate}\`
- **Pipeline**: \`${derivedNames.pipelineName}\`
`;

  const pipelineYaml = generateRepositoryAzurePipelineYaml({
    level: req.level,
    region: req.region,
    workloadKind: req.level === "level3" ? req.workloadKind ?? "app" : undefined,
    application: req.application,
    environments: ["dev", "uat", "prd"]
  });

  return {
    derivedNames,
    files: {
      "terraform/versions.tf": versionsTf,
      "terraform/providers.tf": providersTf,
      "terraform/variables.tf": variablesTf,
      "terraform/main.tf": mainTf,
      "terraform/outputs.tf": outputsTf,
      [tfvarsPath]: tfvarsLines.join("\n") + "\n",
      "pipelines/azure-pipelines.yml": pipelineYaml.yamlContent,
      "README.md": readmeMd
    }
  };
}

function buildResourceSpecificHclAttrs(
  catalogKey: string,
  modIdent: string,
  sourceMode: "official_avm" | "enterprise_wrapper"
): string {
  if (sourceMode === "enterprise_wrapper") {
    return `  # Enterprise wrapper enforces diagnostics, managed identity, and private networking defaults`;
  }
  switch (catalogKey) {
    case "aks":
      return `  kubernetes_version        = var.${modIdent}_kubernetes_version
  sku_tier                  = "Standard"
  private_cluster_enabled   = var.${modIdent}_private_cluster_enabled
  oidc_issuer_enabled       = var.${modIdent}_oidc_issuer_enabled
  workload_identity_enabled = var.${modIdent}_oidc_issuer_enabled
  local_account_disabled    = true
  azure_policy_enabled      = var.${modIdent}_azure_policy_enabled

  managed_identities = {
    system_assigned = true
  }

  default_node_pool = {
    name       = "system"
    vm_size    = var.${modIdent}_system_node_vm_size
    node_count = var.${modIdent}_system_node_count
  }`;
    case "vnet":
      return `  address_space = var.${modIdent}_address_space`;
    case "key-vault":
      return `  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = var.${modIdent}_sku_name
  purge_protection_enabled      = var.${modIdent}_purge_protection_enabled
  soft_delete_retention_days    = var.${modIdent}_soft_delete_retention_days
  public_network_access_enabled = var.${modIdent}_public_network_access_enabled`;
    case "storage-account":
      return `  account_tier                    = var.${modIdent}_account_tier
  account_replication_type        = var.${modIdent}_account_replication_type
  shared_access_key_enabled       = var.${modIdent}_shared_access_key_enabled
  public_network_access_enabled   = var.${modIdent}_public_network_access_enabled
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  allow_nested_items_to_be_public = false`;
    case "log-analytics":
      return `  sku               = var.${modIdent}_sku
  retention_in_days = var.${modIdent}_retention_in_days`;
    case "ai-search":
      return `  sku                           = var.${modIdent}_sku
  replica_count                 = var.${modIdent}_replica_count
  semantic_search_sku           = var.${modIdent}_semantic_search_sku
  public_network_access_enabled = var.${modIdent}_public_network_access_enabled
  local_authentication_enabled  = false`;
    case "cognitive-foundry":
      return `  kind                          = var.${modIdent}_kind
  sku_name                      = var.${modIdent}_sku_name
  public_network_access_enabled = var.${modIdent}_public_network_access_enabled
  local_auth_enabled            = false`;
    default:
      return `  # Pinned official AVM module configuration`;
  }
}

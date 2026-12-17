import {
  deriveAllEnterpriseNames,
  getAzureLocationCode,
  isApprovedLocationForRegion,
  resolveResourceFileBase,
  type AvmModuleCatalogEntry,
  type GenerateBatchTerraformRequest,
  type GenerateTerraformRequest
} from "@tfai/shared";
import { buildSharedModuleFolder } from "../avm/avm-sync-service.js";
import { generateRepositoryAzurePipelineYaml } from "../pipeline/pipeline-generator.js";

export function toTfIdent(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
}

function toHclLiteral(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => toHclLiteral(v)).join(", ")}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.entries(value as Record<string, unknown>);
    if (keys.length === 0) return "{}";
    const entries = keys
      .map(([k, v]) => {
        const safeKey = /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(k) ? k : JSON.stringify(k);
        return `    ${safeKey} = ${toHclLiteral(v)}`;
      })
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
    case "json":
      return "any";
    default:
      return "string";
  }
}

export function resolveSharedModulesRepoUrl(conn?: {
  provider: string;
  organization: string;
  project?: string | null;
  baseUrl?: string;
}): string {
  if (!conn) {
    return "https://github.com/enterprise/azure-shared-avm-enterprise-modules";
  }
  const cleanBase = (conn.baseUrl || "").replace(/\/+$/, "");
  if (conn.provider === "gitea") {
    const host = cleanBase || "http://localhost:3000";
    return `${host}/${conn.organization}/azure-shared-avm-enterprise-modules`;
  }
  if (conn.provider === "azure_devops") {
    const host = cleanBase || "https://dev.azure.com";
    const proj = conn.project || "Platform";
    return `${host}/${conn.organization}/${proj}/_git/azure-shared-avm-enterprise-modules`;
  }
  const ghHost = cleanBase && !cleanBase.includes("api.github.com")
    ? cleanBase.replace(/\/api\/v3$/, "")
    : "https://github.com";
  return `${ghHost}/${conn.organization}/azure-shared-avm-enterprise-modules`;
}

export function buildResourceTerraformModuleFile(
  moduleEntry: AvmModuleCatalogEntry,
  options?: { landingZoneLevel?: string; sharedModulesRepoUrl?: string }
): { fileName: string; folderPath: string; tfContent: string } {
  const fileBase = resolveResourceFileBase(moduleEntry.catalogKey, moduleEntry.tfFileBase);
  const modIdent = toTfIdent(fileBase || moduleEntry.catalogKey);
  const folderPath = buildSharedModuleFolder(moduleEntry);
  const levelLabel = options?.landingZoneLevel || "level3";
  const isUtility = moduleEntry.moduleType === "utility";
  const isAzApi = moduleEntry.avmSource.endsWith("/azapi");

  const varBlocks = moduleEntry.inputsSchema
    .map((field) => {
      const varName = `${modIdent}_${toTfIdent(field.name)}`;
      return `variable "${varName}" {
  type        = ${inferTfType(field.type)}
  description = ${JSON.stringify(field.description)}
  default     = ${toHclLiteral(field.defaultValue ?? null)}
}`;
    })
    .join("\n\n");

  const extraAttrs = buildResourceSpecificHclAttrs(moduleEntry.catalogKey, modIdent);

  const resourceNamePrefix = modIdent.replace(/_/g, "-").slice(0, 12);
  const resourceNameExpr =
    moduleEntry.catalogKey === "storage-account" || moduleEntry.catalogKey === "acr"
      ? `replace("${resourceNamePrefix}\${var.application}\${var.region}\${var.environment}", "-", "")`
      : `"${resourceNamePrefix}-\${local.name_prefix}"`;

  const usesParentId =
    moduleEntry.catalogKey === "aks" ||
    moduleEntry.catalogKey === "vnet" ||
    (moduleEntry.inputsSchema.some((f) => f.name === "parent_id") &&
      !moduleEntry.inputsSchema.some((f) => f.name === "resource_group_name"));

  const rgBindingBlock = `resource "azurerm_resource_group" "workload" {
  count    = var.create_resource_group ? 1 : 0
  name     = var.resource_group_name != "" ? var.resource_group_name : "rg-\${local.name_prefix}"
  location = var.location
  tags     = local.mandatory_tags
}

data "azurerm_resource_group" "existing" {
  count = var.create_resource_group ? 0 : 1
  name  = var.resource_group_name
}`;

  const moduleBody = isUtility
    ? `module "${modIdent}" {
  source  = "${moduleEntry.avmSource}"
  version = "${moduleEntry.pinnedVersion}"
}`
    : isAzApi || moduleEntry.moduleType === "pattern"
      ? `${rgBindingBlock}

module "${modIdent}" {
  source  = "${moduleEntry.avmSource}"
  version = "${moduleEntry.pinnedVersion}"

  # Pattern / azapi module inputs mapped from *.tfvars and resolved_resource_group_*
}`
      : `${rgBindingBlock}

module "${modIdent}" {
  source  = "${moduleEntry.avmSource}"
  version = "${moduleEntry.pinnedVersion}"

  name                = ${resourceNameExpr}
  location            = var.location
${usesParentId ? "  parent_id           = local.resolved_resource_group_id" : "  resource_group_name = local.resolved_resource_group_name"}
${extraAttrs}
  tags = local.mandatory_tags
}`;

  const outputsHcl =
    !isUtility && moduleEntry.outputs.length > 0
      ? moduleEntry.outputs
          .map(
            (o) => `output "${toTfIdent(o.name)}" {
  description = ${JSON.stringify(o.description)}
  value       = try(module.${modIdent}.resource_id, null)
}`
          )
          .join("\n\n")
      : `output "${modIdent}_module_source" {
  description = "Pinned official Microsoft AVM module identifier"
  value       = "${moduleEntry.avmSource}@${moduleEntry.pinnedVersion}"
}`;

  const tfContent = `# Resource Stack: ${fileBase}.tf (lives in azure-shared-avm-enterprise-modules/${folderPath})
# Official AVM Module: ${moduleEntry.avmSource} (v${moduleEntry.pinnedVersion})
# Providers, Terraform version constraints & azurerm backend are inherited centrally from Level 1 Governance (stacks/level1/versions.tf & providers.tf).

locals {
  name_prefix = "\${var.application}-\${var.region}-\${var.environment}"
  resolved_resource_group_name = var.create_resource_group ? azurerm_resource_group.workload[0].name : data.azurerm_resource_group.existing[0].name
  resolved_resource_group_id   = var.create_resource_group ? azurerm_resource_group.workload[0].id : data.azurerm_resource_group.existing[0].id
  mandatory_tags = merge(
    {
      application        = var.application
      environment        = var.environment
      region             = var.region
      landing_zone_level = ${JSON.stringify(levelLabel)}
      managed_by         = "terraform"
      cost_center        = var.cost_center
    },
    var.tags
  )
}

variable "create_resource_group" {
  type        = bool
  description = "True to provision a new Azure Resource Group; false to bind to an existing or pipeline-created Resource Group."
  default     = true
}

variable "resource_group_name" {
  type        = string
  description = "Target Azure Resource Group name (created when create_resource_group=true, or mapped existing RG otherwise)."
  default     = ""
}

variable "dependent_resources" {
  type        = map(string)
  description = "Optional bindings to pre-created or companion resources (vnet, subnet, nsg, nic, public_ip, log_analytics)."
  default     = {}
}

variable "application" {
  type        = string
  description = "Enterprise application identifier."
}

variable "environment" {
  type        = string
  description = "Target deployment environment."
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
  description = "Additional workload tags merged with mandatory enterprise tags."
  default     = {}
}

${varBlocks}

${moduleBody}

${outputsHcl}
`;

  return { fileName: `${fileBase}.tf`, folderPath, tfContent };
}

export interface SynthesizedTerraformBundle {
  files: Record<string, string>;
  referencedModuleSource: string;
  referencedModuleFiles: Record<string, string>;
  derivedNames: ReturnType<typeof deriveAllEnterpriseNames>;
}

export function synthesizeTerraformBundle(
  moduleEntry: AvmModuleCatalogEntry,
  req: GenerateTerraformRequest,
  options?: { sharedModulesRepoUrl?: string; adoProject?: string }
): SynthesizedTerraformBundle {
  if (!isApprovedLocationForRegion(req.region, req.azureLocation)) {
    throw new Error(
      `Azure location '${req.azureLocation}' is not approved for enterprise region '${req.region}'.`
    );
  }

  const derivedNames = deriveAllEnterpriseNames({
    level: req.level,
    region: req.region,
    azureLocation: req.azureLocation,
    workloadKind: req.level === "level3" ? req.workloadKind ?? "app" : undefined,
    application: req.application,
    environment: req.environment,
    component: req.component ?? "infrastructure"
  });

  const fileBase = resolveResourceFileBase(moduleEntry.catalogKey, moduleEntry.tfFileBase);
  const modIdent = toTfIdent(fileBase || moduleEntry.catalogKey);
  const appSlug = req.application.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const envSlug = req.environment.trim().toLowerCase();
  const locCode = getAzureLocationCode(req.azureLocation) || req.region;
  const rgMode = req.resourceGroup?.mode ?? "create_new";
  const resolvedRgName =
    req.resourceGroup?.name?.trim() || `rg-${appSlug}-${locCode}-${envSlug}`;
  const depsEntries = Object.entries(req.dependencies ?? {}).filter(([, v]) => Boolean(v && v.trim()));

  const sharedRepoUrl =
    options?.sharedModulesRepoUrl ||
    "https://github.com/enterprise/azure-shared-avm-enterprise-modules";
  const builtTf = buildResourceTerraformModuleFile(moduleEntry, {
    landingZoneLevel: req.level,
    sharedModulesRepoUrl: sharedRepoUrl
  });
  const referencedModuleSource = `${sharedRepoUrl}//${builtTf.folderPath}/${builtTf.fileName}`;

  const tfvarsLines: string[] = [
    `# Target Repository Scope: ${req.level} (.tfvars-only configuration; no .tf files stored here)`,
    `# Referenced Terraform Stack: ${referencedModuleSource}`,
    `# Official AVM Module       : ${moduleEntry.avmSource} (v${moduleEntry.pinnedVersion})`,
    `# Region Code Mapping       : ${req.azureLocation.toLowerCase()} -> ${locCode.toUpperCase()}`,
    "",
    `application           = ${JSON.stringify(appSlug)}`,
    `environment           = ${JSON.stringify(envSlug)}`,
    `region                = ${JSON.stringify(req.region)}`,
    `location              = ${JSON.stringify(req.azureLocation.toLowerCase())}`,
    `cost_center           = ${JSON.stringify(req.costCenter)}`,
    `create_resource_group = ${rgMode === "create_new" ? "true" : "false"}`,
    `resource_group_name   = ${JSON.stringify(resolvedRgName)}`
  ];

  if (depsEntries.length > 0) {
    tfvarsLines.push(
      `dependent_resources   = ${toHclLiteral(Object.fromEntries(depsEntries))}`
    );
  }

  for (const field of moduleEntry.inputsSchema) {
    const varName = `${modIdent}_${toTfIdent(field.name)}`;
    const explicitlyProvided = req.properties[field.name] !== undefined;
    if (
      !explicitlyProvided &&
      ["name", "location", "resource_group_name", "parent_id"].includes(field.name)
    ) {
      continue;
    }
    const value = explicitlyProvided ? req.properties[field.name] : field.defaultValue;
    if (value !== undefined && (value !== null || explicitlyProvided)) {
      tfvarsLines.push(`${varName} = ${toHclLiteral(value)}`);
    }
  }

  const tfvarsPath = `environments/${envSlug}/${fileBase}.tfvars`;
  const stateKeyTemplate = derivedNames.stateKey.replace(`/${envSlug}/`, "/<env>/");
  const readmeMd = `# ${derivedNames.repositoryName}

Configuration-only Enterprise Landing Zone repository (**\`.tfvars\` only — no \`.tf\` files**).

- **Referenced Module Repository**: [${sharedRepoUrl}](${sharedRepoUrl})
- **Referenced Stack File**: \`${builtTf.folderPath}/${builtTf.fileName}\`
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
    environments: ["dev", "uat", "prd"],
    moduleStackPath: builtTf.folderPath,
    adoProject: options?.adoProject
  });

  return {
    derivedNames,
    referencedModuleSource,
    referencedModuleFiles: {
      [builtTf.fileName]: builtTf.tfContent
    },
    files: {
      [tfvarsPath]: tfvarsLines.join("\n") + "\n",
      "pipelines/azure-pipelines.yml": pipelineYaml.yamlContent,
      "README.md": readmeMd
    }
  };
}

export interface MultiResourceBundleResult {
  files: Record<string, string>;
  referencedModuleFiles: Record<string, string>;
  derivedNames: ReturnType<typeof deriveAllEnterpriseNames>;
  resourcesSummary: Array<{
    catalogKey: string;
    resourceName: string;
    tfvarsPath: string;
    referencedModuleSource: string;
  }>;
}

/**
 * Backend multi-resource synthesis supporting multiple Azure resources in one Pull Request.
 * Produces one `<resource>.tfvars` per resource while inheriting Level 1 central providers/versions.
 */
export function synthesizeMultiResourceTerraformBundle(
  items: Array<{
    moduleEntry: AvmModuleCatalogEntry;
    properties: Record<string, unknown>;
    sourceMode?: "official_avm" | "enterprise_wrapper";
    resourceGroup?: GenerateTerraformRequest["resourceGroup"];
    dependencies?: GenerateTerraformRequest["dependencies"];
  }>,
  req: Omit<GenerateBatchTerraformRequest, "resources">,
  options?: { sharedModulesRepoUrl?: string; adoProject?: string }
): MultiResourceBundleResult {
  if (items.length === 0) {
    throw new Error("At least one resource is required for multi-resource synthesis.");
  }
  const mergedFiles: Record<string, string> = {};
  const mergedReferenced: Record<string, string> = {};
  const resourcesSummary: MultiResourceBundleResult["resourcesSummary"] = [];
  let firstDerived: ReturnType<typeof deriveAllEnterpriseNames> | null = null;

  for (const item of items) {
    const single = synthesizeTerraformBundle(
      item.moduleEntry,
      {
        catalogKey: item.moduleEntry.catalogKey,
        level: req.level,
        workloadKind: req.workloadKind,
        application: req.application,
        region: req.region,
        azureLocation: req.azureLocation,
        environment: req.environment,
        costCenter: req.costCenter,
        component: req.component,
        sourceMode: item.sourceMode ?? "official_avm",
        resourceGroup: item.resourceGroup ?? req.resourceGroup,
        dependencies: item.dependencies ?? req.dependencies,
        properties: item.properties
      },
      options
    );
    if (!firstDerived) firstDerived = single.derivedNames;
    Object.assign(mergedFiles, single.files);
    Object.assign(mergedReferenced, single.referencedModuleFiles);
    const tfvarsPath = Object.keys(single.files).find((k) => k.endsWith(".tfvars")) ?? "";
    resourcesSummary.push({
      catalogKey: item.moduleEntry.catalogKey,
      resourceName: item.moduleEntry.resourceName,
      tfvarsPath,
      referencedModuleSource: single.referencedModuleSource
    });
  }

  return {
    files: mergedFiles,
    referencedModuleFiles: mergedReferenced,
    derivedNames: firstDerived!,
    resourcesSummary
  };
}

function buildResourceSpecificHclAttrs(catalogKey: string, modIdent: string): string {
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
    case "virtual-machines":
    case "avm-res-compute-virtualmachine":
      return `  sku_size                   = var.${modIdent}_sku_size
  os_type                    = var.${modIdent}_os_type
  zone                       = var.${modIdent}_zone
  admin_username             = var.${modIdent}_admin_username
  encryption_at_host_enabled = var.${modIdent}_encryption_at_host_enabled

  managed_identities = {
    system_assigned = true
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
      return `  enable_telemetry = true`;
  }
}

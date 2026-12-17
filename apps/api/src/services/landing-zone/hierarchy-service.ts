import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  deriveAllEnterpriseNames,
  REGION_AZURE_LOCATIONS,
  resolveResourceFileBase,
  type AvmModuleCatalogEntry,
  type EnterpriseRegion,
  type HierarchyLevel,
  type Level3WorkloadKind,
  type RegionalZone
} from "@tfai/shared";
import type { AppConfig } from "../../config/env.js";
import type { AppDb } from "../../db/database.js";
import {
  landingZoneRepositories,
  pullRequests,
  workloadEnvironments,
  workloads
} from "../../db/schema.js";
import {
  synthesizeAgentLandingZone,
  synthesizeRegionalAiGateway,
  synthesizeTraditionalAiWorkload
} from "../ai-lz/ai-lz-service.js";
import {
  buildSharedModuleFolder,
  loadBundledAvmSnapshot,
  syncOfficialAvmToDatabase
} from "../avm/avm-sync-service.js";
import { listCatalogModules, resolveRepoRoot } from "../catalog/catalog-service.js";
import { resolveGitAdapter } from "../git/factory.js";
import { generateRepositoryAzurePipelineYaml } from "../pipeline/pipeline-generator.js";
import { buildResourceTerraformModuleFile } from "../terraform/generator.js";
import { formatHclRecord, mergeHclFiles } from "../terraform/hcl-bridge.js";
import { validateTerraformWorkspace } from "../terraform/validator.js";

export interface HierarchyBlueprintItem {
  key: string;
  hierarchyLevel: HierarchyLevel;
  repoName: string;
  region: EnterpriseRegion;
  pipelineName: string;
  variableGroupName: string | null;
  stateKey: string | null;
  purpose: string;
}

const REGIONAL_HUB_CIDRS: Record<RegionalZone, string> = {
  americas: "10.10.0.0/16",
  asia: "10.20.0.0/16",
  australia: "10.30.0.0/16"
};

const REGIONAL_SPOKE_CIDRS: Record<RegionalZone, string> = {
  americas: "10.11.0.0/16",
  asia: "10.21.0.0/16",
  australia: "10.31.0.0/16"
};

export function getEnterpriseHierarchyBlueprints(): HierarchyBlueprintItem[] {
  const items: HierarchyBlueprintItem[] = [
    {
      key: "shared-avm",
      hierarchyLevel: "shared",
      repoName: "azure-shared-avm-enterprise-modules",
      region: "global",
      pipelineName: "PL-SHARED-AVM-VALIDATE",
      variableGroupName: null,
      stateKey: null,
      purpose:
        "Central shared AVM modules repository (resources/, patterns/, utilities/, stacks/) referenced by L0-L3 .tfvars repos"
    },
    {
      key: "shared-pipelines",
      hierarchyLevel: "shared",
      repoName: "azure-shared-pipeline-templates",
      region: "global",
      pipelineName: "PL-SHARED-TEMPLATES-VALIDATE",
      variableGroupName: null,
      stateKey: null,
      purpose: "Centralized reusable 13-stage Azure DevOps YAML pipeline templates"
    },
    {
      key: "level0",
      hierarchyLevel: "level0",
      ...deriveAllEnterpriseNames({ level: "level0", region: "global" }),
      repositoryName: undefined,
      repoName: "azure-level0-bootstrap",
      region: "global",
      purpose: "Level 0 configuration (.tfvars-only + pipeline) referencing stacks/level0"
    } as HierarchyBlueprintItem,
    {
      key: "level1",
      hierarchyLevel: "level1",
      ...deriveAllEnterpriseNames({ level: "level1", region: "global" }),
      repositoryName: undefined,
      repoName: "azure-level1-governance",
      region: "global",
      purpose:
        "Level 1 AI Governance & RBAC (YAML policies + RBAC definitions + .tfvars + pipeline)"
    } as HierarchyBlueprintItem
  ];

  for (const region of ["americas", "asia", "australia"] as RegionalZone[]) {
    const l2 = deriveAllEnterpriseNames({ level: "level2", region });
    items.push({
      key: `level2-${region}`,
      hierarchyLevel: "level2",
      repoName: l2.repositoryName,
      region,
      pipelineName: l2.pipelineName,
      variableGroupName: l2.variableGroupName,
      stateKey: l2.stateKey,
      purpose: `Regional hub VNet, NSGs, Firewall, Private DNS config (.tfvars-only) for ${region}`
    });

    const gw = deriveAllEnterpriseNames({
      level: "platform_ai_gateway",
      region,
      environment: "prd"
    });
    items.push({
      key: `ai-gateway-${region}`,
      hierarchyLevel: "platform_ai_gateway",
      repoName: gw.repositoryName,
      region,
      pipelineName: gw.pipelineName,
      variableGroupName: gw.variableGroupName,
      stateKey: gw.stateKey,
      purpose: `Shared APIM AI Gateway config (.tfvars-only) for ${region}`
    });
  }

  return items;
}

function readFilesRecursively(dir: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(out, readFilesRecursively(full, rel));
    } else {
      out[rel] = fs.readFileSync(full, "utf8");
    }
  }
  return out;
}

export function buildSharedLevelStackFiles(
  stack: "level0" | "level1" | "level2" | "ai-gateway" | "ai-agent" | "ai-traditional" | "level3"
): Record<string, string> {
  const root = resolveRepoRoot();
  const tplRoot = path.join(root, "templates");

  if (stack === "level0") {
    const raw = readFilesRecursively(path.join(tplRoot, "level0-bootstrap", "terraform"));
    const body = [
      raw["versions.tf"] ?? "",
      raw["variables.tf"] ?? "",
      raw["main.tf"] ?? "",
      raw["outputs.tf"] ?? ""
    ]
      .filter(Boolean)
      .join("\n");
    return {
      "level0_bootstrap.tf":
        `# Enterprise Level 0 Bootstrap Stack (stored in azure-shared-avm-enterprise-modules/stacks/level0)\n\n${body}`
    };
  }

  if (stack === "level1") {
    const raw = readFilesRecursively(path.join(tplRoot, "level1-governance", "terraform"));
    const yamldecodeRbac = `
variable "governance_repo_path" {
  type        = string
  description = "Path to azure-level1-governance repository holding policies/*.yaml and rbac/*.yaml."
  default     = "."
}

locals {
  ai_policy_yaml       = try(yamldecode(file("\${var.governance_repo_path}/policies/ai_governance_policies.yaml")), { definitions = [] })
  security_policy_yaml = try(yamldecode(file("\${var.governance_repo_path}/policies/security_baseline_policies.yaml")), { policies = [] })
  rbac_yaml            = try(yamldecode(file("\${var.governance_repo_path}/rbac/role_assignments.yaml")), { role_assignments = [] })
  rbac_assignments_map = { for item in try(local.rbac_yaml.role_assignments, []) : item.name => item }
}

resource "azurerm_role_assignment" "yaml_driven" {
  for_each = {
    for k, v in local.rbac_assignments_map : k => v
    if try(v.principal_object_id, "") != ""
  }

  scope                = each.value.scope_management_group == "ai_workloads" ? azurerm_management_group.ai_workloads.id : azurerm_management_group.root.id
  role_definition_name = each.value.role_definition_name
  principal_id         = each.value.principal_object_id
}
`;
    const body = [
      raw["variables.tf"] ?? "",
      yamldecodeRbac,
      raw["main.tf"] ?? "",
      raw["outputs.tf"] ?? ""
    ]
      .filter(Boolean)
      .join("\n");
    const centralVersionsTf = raw["versions.tf"]
      ? `# Centralized Terraform Version & Backend Constraints (Maintained in Level 1 Governance)\n${raw["versions.tf"]}`
      : `terraform {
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
    const centralProvidersTf = `# Centralized Terraform Provider Configurations (Inherited by Level 2 & Level 3 Stacks)
provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy    = false
      recover_soft_deleted_key_vaults = true
    }
  }
}

provider "azapi" {}

data "azurerm_client_config" "current" {}
`;
    return {
      "versions.tf": centralVersionsTf,
      "providers.tf": centralProvidersTf,
      "level1_governance.tf":
        `# Enterprise Level 1 Governance Stack driven by YAML policies & RBAC definitions\n\n${body}`
    };
  }

  if (stack === "level2") {
    const raw = readFilesRecursively(path.join(tplRoot, "level2-regional", "terraform"));
    const body = [
      raw["versions.tf"] ?? "",
      raw["variables.tf"] ?? "",
      raw["main.tf"] ?? "",
      raw["outputs.tf"] ?? ""
    ]
      .filter(Boolean)
      .join("\n");
    return {
      "level2_regional.tf":
        `# Enterprise Level 2 Regional Hub Networking Stack\n\n${body}`
    };
  }

  if (stack === "ai-gateway") {
    return synthesizeRegionalAiGateway({
      region: "asia",
      azureLocation: "southeastasia",
      environment: "prd",
      apimSku: "StandardV2_1",
      vnetMode: "Internal",
      tokensPerMinuteQuota: 120000,
      approvedModels: ["gpt-4o", "gpt-4o-mini"],
      costCenter: "CC-AI-PLATFORM"
    }).referencedModuleFiles;
  }

  if (stack === "ai-agent") {
    return synthesizeAgentLandingZone({
      application: "agent",
      region: "asia",
      azureLocation: "southeastasia",
      environment: "dev",
      deploymentMode: "ailz-integrated",
      computeRuntime: "container-apps",
      deploySearchService: true,
      deployCosmosDb: true,
      deployPostgresql: false,
      primaryGatewayRegion: "asia",
      requestedModels: ["gpt-4o"],
      costCenter: "CC-AI-AGENT"
    }).referencedModuleFiles;
  }

  if (stack === "ai-traditional") {
    return synthesizeTraditionalAiWorkload({
      application: "workload",
      workloadKind: "ai-ml",
      pattern: "composable_avm",
      region: "asia",
      azureLocation: "southeastasia",
      environment: "dev",
      includeAzureMl: true,
      includeFoundry: true,
      includeAiSearch: true,
      primaryGatewayRegion: "asia",
      requestedModels: ["gpt-4o"],
      costCenter: "CC-AI-ML"
    }).referencedModuleFiles;
  }

  return {
    "README.md":
      "# Level 3 Workload Stacks\n\nIndividual resource stacks live under `resources/`, `patterns/`, and `utilities/`.\n"
  };
}

function buildSharedAvmRepoFiles(params: {
  modules?: AvmModuleCatalogEntry[];
  consentMirrorAllAvm?: boolean;
}): Record<string, string> {
  const files: Record<string, string> = {};

  // Always include curated Level 0-3 + AI stacks without any main.tf
  for (const stackKey of [
    "level0",
    "level1",
    "level2",
    "ai-gateway",
    "ai-agent",
    "ai-traditional",
    "level3"
  ] as const) {
    const stackFiles = buildSharedLevelStackFiles(stackKey);
    for (const [fName, content] of Object.entries(stackFiles)) {
      files[`stacks/${stackKey}/${fName}`] = content;
    }
  }

  let catalogEntries = params.modules ?? [];
  if (catalogEntries.length === 0) {
    const snap = loadBundledAvmSnapshot().modules;
    const subset = params.consentMirrorAllAvm ? snap : snap.slice(0, 15);
    catalogEntries = subset.map((s) => ({
      catalogKey: s.moduleName,
      resourceName: s.displayName,
      moduleType: s.moduleType,
      tfFileBase: resolveResourceFileBase(s.moduleName),
      category: "Governance",
      description: s.description,
      avmSource: s.avmSource,
      pinnedVersion: s.pinnedVersion,
      enterpriseWrapperPath: `${s.moduleType === "pattern" ? "patterns" : s.moduleType === "utility" ? "utilities" : "resources"}/${s.moduleName}/${resolveResourceFileBase(s.moduleName)}.tf`,
      isAiLzReference: false,
      upstreamRepo: s.repoUrl,
      upstreamRef: s.pinnedVersion,
      license: "MIT",
      inputsSchema: [],
      enterpriseDefaults: {},
      securityControls: [],
      outputs: [],
      dependencies: [],
      exampleHcl: "",
      enabled: true
    }));
  }

  const effectiveEntries = params.consentMirrorAllAvm
    ? catalogEntries
    : catalogEntries.slice(0, 20);

  for (const mod of effectiveEntries) {
    const built = buildResourceTerraformModuleFile(mod);
    const folder = buildSharedModuleFolder(mod);
    files[`${folder}/${built.fileName}`] = built.tfContent;
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    upstreamOrg: "https://github.com/Azure/Azure-Verified-Modules",
    license: "MIT",
    userConsentMirrorAll: Boolean(params.consentMirrorAllAvm),
    counts: {
      total: effectiveEntries.length,
      resources: effectiveEntries.filter((m) => (m.moduleType ?? "resource") === "resource").length,
      patterns: effectiveEntries.filter((m) => m.moduleType === "pattern").length,
      utilities: effectiveEntries.filter((m) => m.moduleType === "utility").length
    },
    modules: effectiveEntries.map((m) => ({
      catalogKey: m.catalogKey,
      moduleType: m.moduleType ?? "resource",
      avmSource: m.avmSource,
      pinnedVersion: m.pinnedVersion,
      path: `${buildSharedModuleFolder(m)}/${resolveResourceFileBase(m.catalogKey, m.tfFileBase)}.tf`
    }))
  };

  files["AVM_CATALOG_MANIFEST.json"] = JSON.stringify(manifest, null, 2) + "\n";
  files["ATTRIBUTION.md"] = `# Microsoft Azure Verified Modules (AVM) Attribution

All resource, pattern, and utility module references in this repository mirror the official [Azure Verified Modules](https://azure.github.io/Azure-Verified-Modules/) catalog under the MIT License with pinned module versions.
`;
  files["README.md"] = `# azure-shared-avm-enterprise-modules

Central Enterprise Terraform & AVM Module Repository.

- \`resources/\` — Pinned official Azure Resource AVM modules (\`<resource>.tf\`, never \`main.tf\`)
- \`patterns/\` — Pinned official Azure Pattern AVM modules
- \`utilities/\` — Pinned official Azure Utility AVM modules
- \`stacks/\` — Enterprise CAF Landing Zone stacks (\`level0\`, \`level1\` YAML-driven governance, \`level2\`, \`ai-gateway\`, \`ai-agent\`, \`ai-traditional\`)
`;

  return files;
}

export function buildBlueprintFiles(params: {
  blueprintKey: string;
  region: EnterpriseRegion;
  storageAccountName?: string;
  federatedSubject?: string;
  modules?: AvmModuleCatalogEntry[];
  consentMirrorAllAvm?: boolean;
}): Record<string, string> {
  const root = resolveRepoRoot();
  const tplRoot = path.join(root, "templates");

  if (params.blueprintKey === "shared-avm") {
    return buildSharedAvmRepoFiles({
      modules: params.modules,
      consentMirrorAllAvm: params.consentMirrorAllAvm ?? true
    });
  }

  if (params.blueprintKey === "shared-pipelines") {
    return readFilesRecursively(path.join(tplRoot, "shared-pipeline-templates"));
  }

  if (params.blueprintKey === "level0") {
    const stName = params.storageAccountName || "sttfstateentl0global";
    const sub =
      params.federatedSubject || "repo:enterprise/azure-level0-bootstrap:ref:refs/heads/main";
    const pipeline = generateRepositoryAzurePipelineYaml({
      level: "level0",
      region: "global",
      environments: ["global"],
      moduleStackPath: "stacks/level0"
    });
    return {
      "environments/global/level0_bootstrap.tfvars": [
        `# Level 0 Enterprise Foundation (.tfvars-only; references azure-shared-avm-enterprise-modules//stacks/level0/level0_bootstrap.tf)`,
        `location             = "southeastasia"`,
        `environment          = "global"`,
        `storage_account_name = ${JSON.stringify(stName)}`,
        `federated_subject    = ${JSON.stringify(sub)}`
      ].join("\n") + "\n",
      "pipelines/azure-pipelines.yml": pipeline.yamlContent,
      "README.md":
        "# azure-level0-bootstrap\n\nConfiguration-only Level 0 repository (`.tfvars` only — no `.tf` files).\n- Referenced Module Stack: `azure-shared-avm-enterprise-modules//stacks/level0/level0_bootstrap.tf`\n- State Key: `level0/bootstrap/terraform.tfstate`\n"
    };
  }

  if (params.blueprintKey === "level1") {
    const pipeline = generateRepositoryAzurePipelineYaml({
      level: "level1",
      region: "global",
      environments: ["global"],
      moduleStackPath: "stacks/level1"
    });
    return {
      "environments/global/level1_governance.tfvars": [
        `# Level 1 Enterprise & AI Governance (.tfvars + YAML policies & RBAC)`,
        `enterprise_prefix   = "ent"`,
        `approved_ai_regions = ["eastus2", "westus", "southeastasia", "eastasia", "australiaeast"]`,
        `approved_ai_models  = ["gpt-4o", "gpt-4o-mini", "text-embedding-3-large"]`
      ].join("\n") + "\n",
      "policies/ai_governance_policies.yaml": `initiative:
  name: init-enterprise-ai-governance
  display_name: Enterprise AI Governance & Data Protection Initiative
  scope: ai_workloads
definitions:
  - name: pol-ai-service-security-baseline
    display_name: "Enterprise AI Services: Disable Local Auth & Public Network Access"
    effect: deny
    rules:
      approved_ai_kinds:
        - AIServices
        - OpenAI
      require_private_endpoint: true
      disable_local_auth: true
  - name: pol-ai-approved-regions
    display_name: "Enterprise AI Services: Enforce Approved Regions"
    effect: deny
    rules:
      resource_types:
        - Microsoft.CognitiveServices/accounts
        - Microsoft.Search/searchServices
        - Microsoft.MachineLearningServices/workspaces
      approved_locations:
        - eastus2
        - westus
        - southeastasia
        - eastasia
        - australiaeast
  - name: pol-ai-approved-models
    display_name: "Enterprise AI Services: Restrict Deployments to Approved Models"
    effect: deny
    rules:
      approved_models:
        - gpt-4o
        - gpt-4o-mini
        - text-embedding-3-large
`,
      "policies/security_baseline_policies.yaml": `policies:
  - name: pol-sec-storage-tls12-https
    enforce_min_tls_version: TLS1_2
    disallow_shared_key_access: true
    disallow_public_blob_access: true
  - name: pol-sec-keyvault-purge-protection
    require_purge_protection: true
    require_private_network: true
`,
      "governance/terraform_governance.yaml": `terraform_governance:
  required_version: ">= 1.13.0, < 2.0.0"
  backend:
    type: azurerm
    use_azuread_auth: true
  providers:
    azurerm: "= 4.81.0"
    azapi: "= 2.13.0"
  centralized_files:
    - stacks/level1/versions.tf
    - stacks/level1/providers.tf
  level3_inheritance_rule: "Level 3 repositories store .tfvars only and inherit providers/versions centrally from Level 1."
`,
      "rbac/role_assignments.yaml": `role_assignments:
  - name: platform-admins-mg-root
    scope_management_group: root
    role_definition_name: Owner
    principal_object_id: ""
  - name: ai-platform-engineers-mg-ai
    scope_management_group: ai_workloads
    role_definition_name: Contributor
    principal_object_id: ""
  - name: security-auditors-mg-root
    scope_management_group: root
    role_definition_name: Reader
    principal_object_id: ""
`,
      "pipelines/azure-pipelines.yml": pipeline.yamlContent,
      "README.md":
        "# azure-level1-governance\n\nConfiguration & YAML Policy/RBAC repository for Level 1 Governance (`.tfvars` + `policies/*.yaml` + `rbac/*.yaml` — zero `.tf` files).\n- Referenced Module Stack: `azure-shared-avm-enterprise-modules//stacks/level1/level1_governance.tf`\n- State Key: `level1/governance/terraform.tfstate`\n"
    };
  }

  if (params.blueprintKey.startsWith("level2-")) {
    const region = params.region as RegionalZone;
    const loc = REGION_AZURE_LOCATIONS[region][0];
    const pipeline = generateRepositoryAzurePipelineYaml({
      level: "level2",
      region,
      environments: ["prd"],
      moduleStackPath: "stacks/level2"
    });
    return {
      "environments/prd/regional_hub_network.tfvars": [
        `# Level 2 Regional Hub & Spoke Networking (.tfvars-only; references azure-shared-avm-enterprise-modules//stacks/level2/level2_regional.tf)`,
        `region                   = ${JSON.stringify(region)}`,
        `location                 = ${JSON.stringify(loc)}`,
        `hub_address_space        = [${JSON.stringify(REGIONAL_HUB_CIDRS[region])}]`,
        `spoke_address_space      = [${JSON.stringify(REGIONAL_SPOKE_CIDRS[region])}]`,
        `allow_forwarded_traffic  = true`,
        `allow_gateway_transit    = true`,
        `enable_hub_spoke_pattern = true`
      ].join("\n") + "\n",
      "pipelines/azure-pipelines.yml": pipeline.yamlContent,
      "README.md":
        `# azure-level2-${region}\n\nConfiguration-only Level 2 Regional Hub Networking for ${region} (${loc}) — zero \`.tf\` files.\n- Referenced Module Stack: \`azure-shared-avm-enterprise-modules//stacks/level2/level2_regional.tf\`\n- State Key: \`level2/${region}/network/terraform.tfstate\`\n`
    };
  }

  if (params.blueprintKey.startsWith("ai-gateway-")) {
    const region = params.region as RegionalZone;
    const loc = REGION_AZURE_LOCATIONS[region][0];
    return synthesizeRegionalAiGateway({
      region,
      azureLocation: loc,
      environment: "prd",
      apimSku: "StandardV2_1",
      vnetMode: "Internal",
      tokensPerMinuteQuota: 120000,
      approvedModels: ["gpt-4o", "gpt-4o-mini"],
      costCenter: `CC-AI-PLATFORM-${region.toUpperCase()}`
    }).files;
  }

  throw new Error(`No blueprint template registered for '${params.blueprintKey}'`);
}

export async function provisionBlueprintRepository(
  db: AppDb,
  config: AppConfig,
  params: {
    gitConnectionId: string;
    blueprintKey: string;
    organization?: string;
    project?: string;
    createPullRequest?: boolean;
    storageAccountName?: string;
    federatedSubject?: string;
    consentMirrorAllAvm?: boolean;
  }
) {
  const blueprint = getEnterpriseHierarchyBlueprints().find((b) => b.key === params.blueprintKey);
  if (!blueprint) {
    throw new Error(`Unknown blueprint '${params.blueprintKey}'`);
  }

  if (params.blueprintKey === "shared-avm" && params.consentMirrorAllAvm) {
    await syncOfficialAvmToDatabase(db, { refreshFromUpstream: true });
  }

  const allModules =
    params.blueprintKey === "shared-avm" ? await listCatalogModules(db) : undefined;

  const { adapter, connection } = await resolveGitAdapter(db, config, params.gitConnectionId);
  const org = params.organization || connection.organization;
  const project = params.project ?? connection.project;

  const existingRepos = await adapter.listRepositories(org, project);
  let repo = existingRepos.find((r) => r.name === blueprint.repoName);
  let repoJustCreated = false;
  if (!repo) {
    repo = await adapter.createRepository({
      organization: org,
      project,
      name: blueprint.repoName,
      description: blueprint.purpose,
      isPrivate: true
    });
    repoJustCreated = true;
  }

  const repoRef = {
    organization: org,
    project,
    repository: repo.name,
    remoteRepoId: repo.id
  };
  const baseBranch = repo.defaultBranch || "main";
  const tree = await adapter.getTree(repoRef, baseBranch);
  const paths = tree.filter((t) => t.type === "blob").map((t) => t.path);
  const existingFiles: Record<string, string> = {};
  if (paths.length > 0 && !repoJustCreated) {
    // Only fetch existing HCL/config files cleanly on non-new repos
    const relevant = paths.filter(
      (p) =>
        p.endsWith(".tfvars") ||
        p.endsWith(".yaml") ||
        p.endsWith(".yml") ||
        p === "README.md"
    );
    if (relevant.length > 0) {
      const fetched = await adapter.getFiles(repoRef, baseBranch, relevant);
      for (const [k, v] of Object.entries(fetched)) {
        if (v !== null) existingFiles[k] = v;
      }
    }
  }

  const proposedFiles = buildBlueprintFiles({
    blueprintKey: params.blueprintKey,
    region: blueprint.region,
    storageAccountName: params.storageAccountName,
    federatedSubject: params.federatedSubject,
    modules: allModules,
    consentMirrorAllAvm: params.consentMirrorAllAvm
  });

  const mergeRes = repoJustCreated && Object.keys(proposedFiles).length > 30
    ? {
        status: "merged" as const,
        requiresManualReview: false,
        mergedFiles: await formatHclRecord(proposedFiles, config.HCL_ENGINE_BIN),
        conflicts: [],
        addedKeys: Object.keys(proposedFiles),
        skippedDuplicateKeys: [],
        updatedKeys: [],
        fileSummaries: Object.keys(proposedFiles).map((file) => ({
          file,
          action: "created" as const
        })),
        parseErrors: []
      }
    : await mergeHclFiles(
        {
          existingFiles,
          proposedFiles,
          resolutionMode: repoJustCreated ? "apply_approved_updates" : "safe_merge",
          approvedBlockKeys: repoJustCreated ? ["file.README.md"] : undefined
        },
        config.HCL_ENGINE_BIN
      );

  if (mergeRes.requiresManualReview) {
    throw new Error(
      `Blueprint merge detected conflicts in ${blueprint.repoName}; manual review required.`
    );
  }

  // Validate HCL templates + paired shared module stacks when Level blueprint contains .tfvars
  const hasTfvars = Object.keys(mergeRes.mergedFiles).some((k) => k.endsWith(".tfvars"));
  if (hasTfvars && blueprint.region !== "global") {
    const stackKey = blueprint.key.startsWith("level2-") ? "level2" : "ai-gateway";
    const stackFormatted = await formatHclRecord(
      buildSharedLevelStackFiles(stackKey),
      config.HCL_ENGINE_BIN
    );
    const val = await validateTerraformWorkspace({
      files: mergeRes.mergedFiles,
      referencedModuleFiles: stackFormatted,
      region: blueprint.region,
      azureLocation: REGION_AZURE_LOCATIONS[blueprint.region][0],
      environment: "prd",
      terraformBin: config.TERRAFORM_BIN,
      hclEngineBin: config.HCL_ENGINE_BIN
    });
    if (!val.hclSyntaxValid || !val.secretScanPassed) {
      throw new Error(`Validation failed for blueprint ${blueprint.repoName}`);
    }
  }

  const changedFiles = Object.keys(mergeRes.mergedFiles)
    .filter((k) => mergeRes.mergedFiles[k] !== existingFiles[k])
    .map((k) => ({ path: k, content: mergeRes.mergedFiles[k] }));

  let prInfo = null;
  let commitSha = "";
  if (changedFiles.length > 0) {
    const branchName = params.createPullRequest
      ? `feature/init-${blueprint.repoName}`
      : baseBranch;
    if (params.createPullRequest) {
      const branches = await adapter.listBranches(repoRef);
      if (!branches.some((b) => b.name === branchName)) {
        await adapter.createBranch(repoRef, baseBranch, branchName);
      }
    }
    const commit = await adapter.commitFiles(
      repoRef,
      branchName,
      `chore: initialize ${blueprint.repoName} enterprise template`,
      changedFiles
    );
    commitSha = commit.commitSha;

    if (params.createPullRequest) {
      prInfo = await adapter.createPullRequest(repoRef, {
        title: `[${blueprint.hierarchyLevel.toUpperCase()}] Initialize ${blueprint.repoName}`,
        description: `${blueprint.purpose}\n\n- Pipeline: \`${blueprint.pipelineName}\`\n- State Key: \`${blueprint.stateKey ?? "N/A"}\``,
        sourceBranch: branchName,
        targetBranch: baseBranch
      });
    }
  }

  const now = new Date().toISOString();
  const existingDbRepo = await db
    .select()
    .from(landingZoneRepositories)
    .where(eq(landingZoneRepositories.repoName, repo.name))
    .get();

  let repoRecordId = existingDbRepo?.id;
  if (!repoRecordId) {
    repoRecordId = crypto.randomUUID();
    await db.insert(landingZoneRepositories).values({
      id: repoRecordId,
      gitConnectionId: connection.id,
      hierarchyLevel: blueprint.hierarchyLevel,
      workloadKind: null,
      repoName: repo.name,
      remoteRepoId: repo.id,
      defaultBranch: baseBranch,
      region: blueprint.region,
      pipelineName: blueprint.pipelineName,
      initializedAt: now,
      createdAt: now
    });
  }

  if (prInfo) {
    await db.insert(pullRequests).values({
      id: crypto.randomUUID(),
      changesetId: `init-${blueprint.key}`,
      repositoryId: repoRecordId,
      providerPrId: prInfo.providerPrId,
      prNumber: prInfo.prNumber,
      title: prInfo.title,
      sourceBranch: prInfo.sourceBranch,
      targetBranch: prInfo.targetBranch,
      prUrl: prInfo.url,
      status: prInfo.status,
      lastSyncedAt: now
    });
  }

  return {
    repository: repo,
    commitSha,
    pullRequest: prInfo,
    changedFilesCount: changedFiles.length
  };
}

export interface BatchProvisionItemResult {
  blueprintKey: string;
  repoName: string;
  hierarchyLevel: HierarchyLevel;
  status: "created" | "synced" | "failed";
  changedFilesCount: number;
  repoUrl?: string;
  commitSha?: string;
  pullRequestUrl?: string;
  error?: string;
}

export async function provisionBatchBlueprintRepositories(
  db: AppDb,
  config: AppConfig,
  params: {
    gitConnectionId: string;
    blueprintKeys: string[];
    organization?: string;
    project?: string;
    createPullRequest?: boolean;
    storageAccountName?: string;
    federatedSubject?: string;
    consentMirrorAllAvm?: boolean;
  }
): Promise<{
  results: BatchProvisionItemResult[];
  succeededCount: number;
  failedCount: number;
}> {
  const blueprints = getEnterpriseHierarchyBlueprints();
  const uniqueKeys = [...new Set(params.blueprintKeys)];
  const results: BatchProvisionItemResult[] = [];

  for (const key of uniqueKeys) {
    const bp = blueprints.find((b) => b.key === key);
    if (!bp) {
      results.push({
        blueprintKey: key,
        repoName: key,
        hierarchyLevel: "shared",
        status: "failed",
        changedFilesCount: 0,
        error: `Unknown blueprint '${key}'`
      });
      continue;
    }

    try {
      const res = await provisionBlueprintRepository(db, config, {
        gitConnectionId: params.gitConnectionId,
        blueprintKey: key,
        organization: params.organization,
        project: params.project,
        createPullRequest: params.createPullRequest ?? false,
        storageAccountName: params.storageAccountName,
        federatedSubject: params.federatedSubject,
        consentMirrorAllAvm: params.consentMirrorAllAvm
      });
      results.push({
        blueprintKey: key,
        repoName: res.repository.name,
        hierarchyLevel: bp.hierarchyLevel,
        status: res.changedFilesCount > 0 ? "created" : "synced",
        changedFilesCount: res.changedFilesCount,
        repoUrl: res.repository.url,
        commitSha: res.commitSha || undefined,
        pullRequestUrl: res.pullRequest?.url
      });
    } catch (err) {
      results.push({
        blueprintKey: key,
        repoName: bp.repoName,
        hierarchyLevel: bp.hierarchyLevel,
        status: "failed",
        changedFilesCount: 0,
        error: (err as Error).message
      });
    }
  }

  const succeededCount = results.filter((r) => r.status !== "failed").length;
  const failedCount = results.length - succeededCount;
  return { results, succeededCount, failedCount };
}

export async function registerWorkloadWithEnvironment(
  db: AppDb,
  params: {
    gitConnectionId: string;
    application: string;
    workloadKind: Level3WorkloadKind;
    region: RegionalZone;
    environment: string;
    architecturePattern: string;
    azureConnectionId?: string;
    aiGatewayRepoId?: string;
    failoverGatewayRepoId?: string;
  }
) {
  const derived = deriveAllEnterpriseNames({
    level: "level3",
    workloadKind: params.workloadKind,
    application: params.application,
    region: params.region,
    environment: params.environment
  });

  const now = new Date().toISOString();
  let repoRow = await db
    .select()
    .from(landingZoneRepositories)
    .where(eq(landingZoneRepositories.repoName, derived.repositoryName))
    .get();

  if (!repoRow) {
    const id = crypto.randomUUID();
    repoRow = {
      id,
      gitConnectionId: params.gitConnectionId,
      hierarchyLevel: "level3",
      workloadKind: params.workloadKind,
      repoName: derived.repositoryName,
      remoteRepoId: null,
      defaultBranch: "main",
      region: params.region,
      pipelineName: derived.pipelineName,
      initializedAt: now,
      createdAt: now
    };
    await db.insert(landingZoneRepositories).values(repoRow);
  }

  let workloadRow = await db
    .select()
    .from(workloads)
    .where(eq(workloads.repositoryId, repoRow.id))
    .get();

  if (!workloadRow) {
    const wid = crypto.randomUUID();
    workloadRow = {
      id: wid,
      repositoryId: repoRow.id,
      name: params.application.toLowerCase(),
      workloadType: params.workloadKind,
      region: params.region,
      aiGatewayRepoId: params.aiGatewayRepoId ?? null,
      failoverGatewayRepoId: params.failoverGatewayRepoId ?? null,
      architecturePattern: params.architecturePattern,
      createdAt: now
    };
    await db.insert(workloads).values(workloadRow);
  }

  const existingEnvs = await db
    .select()
    .from(workloadEnvironments)
    .where(eq(workloadEnvironments.workloadId, workloadRow.id));

  let envRow = existingEnvs.find((e) => e.environmentCode === params.environment.toLowerCase());
  if (!envRow) {
    envRow = {
      id: crypto.randomUUID(),
      workloadId: workloadRow.id,
      environmentCode: params.environment.toLowerCase(),
      azureConnectionId: params.azureConnectionId ?? null,
      variableGroupName: derived.variableGroupName,
      secureFileName: derived.secureFileName,
      stateKey: derived.stateKey,
      folderCreated: true,
      lastValidatedAt: now,
      createdAt: now
    };
    await db.insert(workloadEnvironments).values(envRow);
  }

  return { repository: repoRow, workload: workloadRow, environment: envRow, derived };
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  deriveAllEnterpriseNames,
  REGION_AZURE_LOCATIONS,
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
import { resolveRepoRoot } from "../catalog/catalog-service.js";
import { synthesizeRegionalAiGateway } from "../ai-lz/ai-lz-service.js";
import { resolveGitAdapter } from "../git/factory.js";
import { mergeHclFiles } from "../terraform/hcl-bridge.js";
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
      purpose: "Enterprise AVM wrappers enforcing naming, tags, private networking, and diagnostics"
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
      purpose: "Terraform state storage backend, Key Vault, Log Analytics, and WIF identities"
    } as HierarchyBlueprintItem,
    {
      key: "level1",
      hierarchyLevel: "level1",
      ...deriveAllEnterpriseNames({ level: "level1", region: "global" }),
      repositoryName: undefined,
      repoName: "azure-level1-governance",
      region: "global",
      purpose: "Management groups, RBAC, Azure Policy initiatives, and AI governance guardrails"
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
      purpose: `Regional hub VNet, NSGs, Route Tables, Firewall, Private DNS for ${region}`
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
      purpose: `Shared APIM AI Gateway for ${region} (routing, token rate limits, telemetry)`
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

export function buildBlueprintFiles(params: {
  blueprintKey: string;
  region: EnterpriseRegion;
  storageAccountName?: string;
  federatedSubject?: string;
}): Record<string, string> {
  const root = resolveRepoRoot();
  const tplRoot = path.join(root, "templates");

  if (params.blueprintKey === "shared-avm") {
    return readFilesRecursively(path.join(tplRoot, "enterprise-avm-wrappers"));
  }
  if (params.blueprintKey === "shared-pipelines") {
    return readFilesRecursively(path.join(tplRoot, "shared-pipeline-templates"));
  }
  if (params.blueprintKey === "level0") {
    const files = readFilesRecursively(path.join(tplRoot, "level0-bootstrap"));
    const stName = params.storageAccountName || "sttfstateentl0global";
    const sub = params.federatedSubject || "repo:enterprise/azure-level0-bootstrap:ref:refs/heads/main";
    files["environments/global/terraform.tfvars"] = [
      `location             = "southeastasia"`,
      `environment          = "global"`,
      `storage_account_name = ${JSON.stringify(stName)}`,
      `federated_subject    = ${JSON.stringify(sub)}`
    ].join("\n") + "\n";
    files["README.md"] =
      "# azure-level0-bootstrap\n\nLevel 0 Enterprise Foundation (Remote Terraform State, Key Vault, Log Analytics, WIF Identities).\nState Key: `level0/bootstrap/terraform.tfstate`\n";
    return files;
  }
  if (params.blueprintKey === "level1") {
    const files = readFilesRecursively(path.join(tplRoot, "level1-governance"));
    files["environments/global/terraform.tfvars"] =
      'enterprise_prefix = "ent"\n';
    files["README.md"] =
      "# azure-level1-governance\n\nLevel 1 Enterprise & AI Governance (Management Groups, RBAC, Azure Policy, AI Service/Model/Region Policies).\nState Key: `level1/governance/terraform.tfstate`\n";
    return files;
  }
  if (params.blueprintKey.startsWith("level2-")) {
    const region = params.region as RegionalZone;
    const files = readFilesRecursively(path.join(tplRoot, "level2-regional"));
    const loc = REGION_AZURE_LOCATIONS[region][0];
    files["environments/prd/terraform.tfvars"] = [
      `region            = ${JSON.stringify(region)}`,
      `location          = ${JSON.stringify(loc)}`,
      `hub_address_space = [${JSON.stringify(REGIONAL_HUB_CIDRS[region])}]`
    ].join("\n") + "\n";
    files["README.md"] =
      `# azure-level2-${region}\n\nLevel 2 Regional Foundation Hub Networking for ${region} (${loc}).\nState Key: \`level2/${region}/network/terraform.tfstate\`\n`;
    return files;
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
  }
) {
  const blueprint = getEnterpriseHierarchyBlueprints().find((b) => b.key === params.blueprintKey);
  if (!blueprint) {
    throw new Error(`Unknown blueprint '${params.blueprintKey}'`);
  }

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
  if (paths.length > 0) {
    const fetched = await adapter.getFiles(repoRef, baseBranch, paths);
    for (const [k, v] of Object.entries(fetched)) {
      if (v !== null) existingFiles[k] = v;
    }
  }

  const proposedFiles = buildBlueprintFiles({
    blueprintKey: params.blueprintKey,
    region: blueprint.region,
    storageAccountName: params.storageAccountName,
    federatedSubject: params.federatedSubject
  });

  const mergeRes = await mergeHclFiles(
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

  // Validate HCL templates when blueprint contains Terraform files
  const hasTf = Object.keys(mergeRes.mergedFiles).some((k) => k.endsWith(".tf"));
  if (hasTf && blueprint.region !== "global") {
    const val = await validateTerraformWorkspace({
      files: mergeRes.mergedFiles,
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
        federatedSubject: params.federatedSubject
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

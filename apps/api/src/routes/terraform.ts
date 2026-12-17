import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  formatEnterprisePullRequestTitle,
  formatFeatureBranchName,
  type AvmModuleCatalogEntry,
  type GenerateTerraformRequest,
  type TerraformGenerationPreview
} from "@tfai/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import {
  deployments,
  environments,
  generatedChangesets,
  gitConnections,
  landingZoneRepositories,
  pullRequests
} from "../db/schema.js";
import { getFlociStatus } from "../services/azure/floci-client.js";
import { getCatalogModuleByKey } from "../services/catalog/catalog-service.js";
import { resolveGitAdapter } from "../services/git/factory.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";
import {
  resolveSharedModulesRepoUrl,
  synthesizeMultiResourceTerraformBundle,
  synthesizeTerraformBundle
} from "../services/terraform/generator.js";
import { formatHclRecord, inspectHclFiles, mergeHclFiles } from "../services/terraform/hcl-bridge.js";
import { validateTerraformWorkspace } from "../services/terraform/validator.js";

const resourceGroupSchema = z
  .object({
    mode: z.enum(["create_new", "use_existing"]).default("create_new"),
    name: z.string().trim().min(1)
  })
  .optional();

const dependenciesSchema = z
  .object({
    vnetName: z.string().trim().optional(),
    subnetName: z.string().trim().optional(),
    nsgName: z.string().trim().optional(),
    nicName: z.string().trim().optional(),
    publicIpName: z.string().trim().optional(),
    logAnalyticsName: z.string().trim().optional()
  })
  .optional();

const previewSchema = z.object({
  catalogKey: z.string().trim().min(1),
  level: z.enum(["level0", "level1", "level2", "platform_ai_gateway", "level3"]).default("level3"),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]).optional(),
  application: z.string().trim().min(2),
  region: z.enum(["americas", "asia", "australia"]),
  azureLocation: z.string().trim().min(2),
  environment: z.string().trim().min(2),
  costCenter: z.string().trim().min(2).default("CC-CLOUD-001"),
  component: z.string().trim().optional(),
  sourceMode: z.enum(["official_avm", "enterprise_wrapper"]).default("official_avm"),
  resourceGroup: resourceGroupSchema,
  dependencies: dependenciesSchema,
  properties: z.record(z.string(), z.unknown()).default({}),
  gitConnectionId: z.string().optional(),
  repositoryName: z.string().optional(),
  baseBranch: z.string().default("main"),
  organization: z.string().optional(),
  project: z.string().optional(),
  existingFiles: z.record(z.string(), z.string()).optional(),
  resolutionMode: z.enum(["safe_merge", "apply_approved_updates"]).default("safe_merge"),
  approvedBlockKeys: z.array(z.string()).optional(),
  runTerraformValidate: z.boolean().default(false)
});

const commitChangesetSchema = z.object({
  gitConnectionId: z.string().min(1),
  organization: z.string().trim().min(1),
  project: z.string().optional().nullable(),
  repositoryName: z.string().trim().min(1),
  baseBranch: z.string().trim().default("main"),
  targetBranch: z.string().trim().optional(),
  strategy: z.enum(["pr", "direct_dev"]).default("pr"),
  autoCreateRepo: z.boolean().default(true),
  commitMessage: z.string().trim().optional(),
  prTitle: z.string().trim().optional(),
  prDescription: z.string().optional()
});

const previewBatchSchema = z.object({
  resources: z
    .array(
      z.object({
        catalogKey: z.string().trim().min(1),
        properties: z.record(z.string(), z.unknown()).default({}),
        sourceMode: z.enum(["official_avm", "enterprise_wrapper"]).default("official_avm"),
        resourceGroup: resourceGroupSchema,
        dependencies: dependenciesSchema
      })
    )
    .min(1),
  level: z.enum(["level0", "level1", "level2", "platform_ai_gateway", "level3"]).default("level3"),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]).optional(),
  application: z.string().trim().min(2),
  region: z.enum(["americas", "asia", "australia"]),
  azureLocation: z.string().trim().min(2),
  environment: z.string().trim().min(2),
  costCenter: z.string().trim().min(2).default("CC-CLOUD-001"),
  component: z.string().trim().optional(),
  resourceGroup: resourceGroupSchema,
  dependencies: dependenciesSchema,
  gitConnectionId: z.string().optional(),
  repositoryName: z.string().optional(),
  baseBranch: z.string().default("main"),
  organization: z.string().optional(),
  project: z.string().optional(),
  existingFiles: z.record(z.string(), z.string()).optional(),
  resolutionMode: z.enum(["safe_merge", "apply_approved_updates"]).default("safe_merge"),
  approvedBlockKeys: z.array(z.string()).optional(),
  runTerraformValidate: z.boolean().default(false)
});

async function runSharedChangesetPreview(params: {
  db: AppDb;
  config: AppConfig;
  request: FastifyRequest;
  reply: FastifyReply;
  session: AuthSession;
  baseInput: {
    level: "level0" | "level1" | "level2" | "platform_ai_gateway" | "level3";
    workloadKind?: "app" | "ai-agent" | "ai-ml" | "ai-rag";
    application: string;
    region: "americas" | "asia" | "australia";
    azureLocation: string;
    environment: string;
    costCenter: string;
    component?: string;
    resourceGroup?: GenerateTerraformRequest["resourceGroup"];
    dependencies?: GenerateTerraformRequest["dependencies"];
    gitConnectionId?: string;
    repositoryName?: string;
    baseBranch: string;
    organization?: string;
    project?: string;
    existingFiles?: Record<string, string>;
    resolutionMode: "safe_merge" | "apply_approved_updates";
    approvedBlockKeys?: string[];
    runTerraformValidate: boolean;
  };
  items: Array<{
    mod: AvmModuleCatalogEntry;
    properties: Record<string, unknown>;
    sourceMode: "official_avm" | "enterprise_wrapper";
    resourceGroup?: GenerateTerraformRequest["resourceGroup"];
    dependencies?: GenerateTerraformRequest["dependencies"];
  }>;
}) {
  const { db, config, request, reply, session, baseInput, items } = params;
  const envRow = await db
    .select()
    .from(environments)
    .where(eq(environments.code, baseInput.environment.toLowerCase()))
    .get();
  if (!envRow) {
    return reply.code(400).send({
      error: `Environment '${baseInput.environment}' is not registered. Ask an administrator to register it first.`
    });
  }

  const existingFiles: Record<string, string> = { ...(baseInput.existingFiles ?? {}) };
  let repoId = baseInput.repositoryName ?? "local-preview";
  let sharedModulesRepoUrl: string | undefined;
  let adoProject: string | undefined;

  const lookupConn = baseInput.gitConnectionId
    ? await db
        .select()
        .from(gitConnections)
        .where(eq(gitConnections.id, baseInput.gitConnectionId))
        .get()
    : await db.select().from(gitConnections).get();
  if (lookupConn) {
    sharedModulesRepoUrl = resolveSharedModulesRepoUrl({
      provider: lookupConn.provider,
      organization: baseInput.organization || lookupConn.organization,
      project: baseInput.project ?? lookupConn.project,
      baseUrl: lookupConn.baseUrl
    });
    adoProject =
      lookupConn.provider === "azure_devops"
        ? baseInput.project ?? lookupConn.project ?? undefined
        : undefined;
  }

  if (
    baseInput.gitConnectionId &&
    baseInput.repositoryName &&
    Object.keys(existingFiles).length === 0
  ) {
    const { adapter, connection } = await resolveGitAdapter(db, config, baseInput.gitConnectionId);
    const repoRef = {
      organization: baseInput.organization || connection.organization,
      project: baseInput.project ?? connection.project,
      repository: baseInput.repositoryName
    };
    const tree = await adapter.getTree(repoRef, baseInput.baseBranch);
    const relevantPaths = tree
      .filter(
        (e) =>
          e.type === "blob" &&
          (e.path.endsWith(".tf") ||
            e.path.endsWith(".tfvars") ||
            e.path === "README.md" ||
            e.path.endsWith(".yml"))
      )
      .map((e) => e.path);
    if (relevantPaths.length > 0) {
      const fetched = await adapter.getFiles(repoRef, baseInput.baseBranch, relevantPaths);
      for (const [k, v] of Object.entries(fetched)) {
        if (v !== null) existingFiles[k] = v;
      }
    }
    const repoRow = await db
      .select()
      .from(landingZoneRepositories)
      .where(eq(landingZoneRepositories.repoName, baseInput.repositoryName))
      .get();
    repoId = repoRow?.id ?? `${connection.id}:${baseInput.repositoryName}`;
  }

  const inspectionBefore = await inspectHclFiles(existingFiles, config.HCL_ENGINE_BIN);

  let synthesizedFiles: Record<string, string>;
  let synthesizedReferenced: Record<string, string>;
  let derivedNames: ReturnType<typeof synthesizeTerraformBundle>["derivedNames"];
  let referencedModuleSource: string | undefined;
  let resourcesSummary:
    | Array<{ catalogKey: string; resourceName: string; tfvarsPath: string }>
    | undefined;

  try {
    if (items.length === 1) {
      const singleItem = items[0];
      const genReq: GenerateTerraformRequest = {
        catalogKey: singleItem.mod.catalogKey,
        level: baseInput.level,
        workloadKind: baseInput.workloadKind,
        application: baseInput.application,
        region: baseInput.region,
        azureLocation: baseInput.azureLocation,
        environment: baseInput.environment.toLowerCase(),
        costCenter: baseInput.costCenter,
        component: baseInput.component,
        sourceMode: singleItem.sourceMode,
        resourceGroup: singleItem.resourceGroup ?? baseInput.resourceGroup,
        dependencies: singleItem.dependencies ?? baseInput.dependencies,
        properties: singleItem.properties
      };
      const single = synthesizeTerraformBundle(singleItem.mod, genReq, {
        sharedModulesRepoUrl,
        adoProject
      });
      synthesizedFiles = single.files;
      synthesizedReferenced = single.referencedModuleFiles;
      derivedNames = single.derivedNames;
      referencedModuleSource = single.referencedModuleSource;
    } else {
      const multi = synthesizeMultiResourceTerraformBundle(
        items.map((it) => ({
          moduleEntry: it.mod,
          properties: it.properties,
          sourceMode: it.sourceMode,
          resourceGroup: it.resourceGroup,
          dependencies: it.dependencies
        })),
        {
          level: baseInput.level,
          workloadKind: baseInput.workloadKind,
          application: baseInput.application,
          region: baseInput.region,
          azureLocation: baseInput.azureLocation,
          environment: baseInput.environment.toLowerCase(),
          costCenter: baseInput.costCenter,
          component: baseInput.component,
          resourceGroup: baseInput.resourceGroup,
          dependencies: baseInput.dependencies
        },
        { sharedModulesRepoUrl, adoProject }
      );
      synthesizedFiles = multi.files;
      synthesizedReferenced = multi.referencedModuleFiles;
      derivedNames = multi.derivedNames;
      referencedModuleSource = multi.resourcesSummary[0]?.referencedModuleSource;
      resourcesSummary = multi.resourcesSummary.map((r) => ({
        catalogKey: r.catalogKey,
        resourceName: r.resourceName,
        tfvarsPath: r.tfvarsPath
      }));
    }
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }

  if (existingFiles["README.md"] !== undefined) {
    delete synthesizedFiles["README.md"];
  }
  if (existingFiles["pipelines/azure-pipelines.yml"] !== undefined) {
    delete synthesizedFiles["pipelines/azure-pipelines.yml"];
  }

  const mergeResult = await mergeHclFiles(
    {
      existingFiles,
      proposedFiles: synthesizedFiles,
      resolutionMode: baseInput.resolutionMode,
      approvedBlockKeys: baseInput.approvedBlockKeys
    },
    config.HCL_ENGINE_BIN
  );

  const formattedReferencedFiles = await formatHclRecord(
    synthesizedReferenced,
    config.HCL_ENGINE_BIN
  );

  const validation = await validateTerraformWorkspace({
    files: mergeResult.mergedFiles,
    referencedModuleFiles: formattedReferencedFiles,
    region: baseInput.region,
    azureLocation: baseInput.azureLocation,
    environment: baseInput.environment.toLowerCase(),
    terraformBin: config.TERRAFORM_BIN,
    hclEngineBin: config.HCL_ENGINE_BIN,
    runTerraformValidate: baseInput.runTerraformValidate
  });

  const resourceSlug =
    items.length === 1 ? items[0].mod.catalogKey : `${items.length}-resources`;
  const branchName = formatFeatureBranchName({
    application: baseInput.application,
    region: baseInput.region,
    environment: baseInput.environment.toLowerCase(),
    resourceSlug
  });

  const summaryTitle =
    items.length === 1
      ? `Add ${items[0].mod.resourceName} infrastructure`
      : `Add ${items.map((i) => i.mod.catalogKey).join(", ")} infrastructure`;
  const pullRequestTitle = formatEnterprisePullRequestTitle({
    level: baseInput.level,
    workloadKind: baseInput.level === "level3" ? baseInput.workloadKind ?? "app" : undefined,
    application: baseInput.application,
    region: baseInput.region,
    environment: baseInput.environment.toLowerCase(),
    summary: summaryTitle
  });

  const changesetId = crypto.randomUUID();
  const status = mergeResult.requiresManualReview
    ? "conflict_blocked"
    : validation.valid
      ? "validated"
      : "previewed";

  const changedPaths = Object.keys(mergeResult.mergedFiles).filter(
    (k) => mergeResult.mergedFiles[k] !== existingFiles[k]
  );

  const catalogKeyLabel = items.map((i) => i.mod.catalogKey).join(",");

  await db.insert(generatedChangesets).values({
    id: changesetId,
    repositoryId: repoId,
    workloadId: null,
    environmentCode: baseInput.environment.toLowerCase(),
    resourceCatalogKey: catalogKeyLabel,
    branchName,
    commitStrategy: envRow.requiresApproval || envRow.code === "prd" ? "pr" : "pr",
    diffSummaryJson: JSON.stringify({
      changedPaths,
      mergeResult,
      existingFiles,
      stateKey: derivedNames.stateKey,
      repositoryName: derivedNames.repositoryName,
      pipelineName: derivedNames.pipelineName,
      variableGroupName: derivedNames.variableGroupName,
      resourcesSummary
    }),
    validationReportJson: JSON.stringify(validation),
    rollbackSnapshotJson: JSON.stringify({
      baseBranch: baseInput.baseBranch,
      previousFiles: existingFiles,
      existingFiles,
      changedPaths
    }),
    status,
    createdBy: session.email,
    createdAt: new Date().toISOString()
  });

  await recordAuditLog(db, {
    session,
    action: "terraform.changeset.preview",
    targetType: "changeset",
    targetId: changesetId,
    outcome: "success",
    details: {
      catalogKey: catalogKeyLabel,
      resourceCount: items.length,
      environment: baseInput.environment,
      mergeStatus: mergeResult.status,
      valid: validation.valid
    },
    request
  });

  const response: TerraformGenerationPreview = {
    changesetId,
    repositoryName: derivedNames.repositoryName,
    pipelineName: derivedNames.pipelineName,
    variableGroupName: derivedNames.variableGroupName,
    stateKey: derivedNames.stateKey,
    branchName,
    pullRequestTitle,
    mergeResult,
    existingFiles,
    referencedModuleSource,
    referencedModuleFiles: formattedReferencedFiles,
    resourcesSummary,
    validation,
    inspectionBefore
  };
  return response;
}

export function registerTerraformRoutes(
  app: FastifyInstance,
  db: AppDb,
  config: AppConfig
): void {
  app.post(
    "/api/terraform/preview",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = previewSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      const input = parsed.data;
      const mod = await getCatalogModuleByKey(db, input.catalogKey);
      if (!mod) {
        return reply.code(404).send({ error: `Catalog module '${input.catalogKey}' not found` });
      }
      return runSharedChangesetPreview({
        db,
        config,
        request,
        reply,
        session,
        baseInput: input,
        items: [{ mod, properties: input.properties, sourceMode: input.sourceMode }]
      });
    }
  );

  app.post(
    "/api/terraform/preview-batch",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = previewBatchSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      const input = parsed.data;
      const resolvedItems: Array<{
        mod: AvmModuleCatalogEntry;
        properties: Record<string, unknown>;
        sourceMode: "official_avm" | "enterprise_wrapper";
        resourceGroup?: GenerateTerraformRequest["resourceGroup"];
        dependencies?: GenerateTerraformRequest["dependencies"];
      }> = [];
      for (const r of input.resources) {
        const mod = await getCatalogModuleByKey(db, r.catalogKey);
        if (!mod) {
          return reply.code(404).send({ error: `Catalog module '${r.catalogKey}' not found` });
        }
        resolvedItems.push({
          mod,
          properties: r.properties,
          sourceMode: r.sourceMode,
          resourceGroup: r.resourceGroup,
          dependencies: r.dependencies
        });
      }
      return runSharedChangesetPreview({
        db,
        config,
        request,
        reply,
        session,
        baseInput: input,
        items: resolvedItems
      });
    }
  );

  app.get("/api/terraform/discovered-resources", async () => {
    const csRows = await db.select().from(generatedChangesets).orderBy(desc(generatedChangesets.createdAt)).limit(40);
    const depRows = await db.select().from(deployments).orderBy(desc(deployments.startedAt)).limit(25);
    const floci = await getFlociStatus();

    const rgsMap = new Map<string, { name: string; source: string; location: string }>();
    const vnets = new Set<string>();
    const subnets = new Set<string>();
    const nsgs = new Set<string>();
    const nics = new Set<string>();
    const publicIps = new Set<string>();

    for (const fg of floci.resourceGroups) {
      rgsMap.set(fg.name, { name: fg.name, source: "Floci Local Azure", location: fg.location });
    }

    for (const d of depRows) {
      if (d.planSummaryJson) {
        try {
          const sum = JSON.parse(d.planSummaryJson) as { resourceGroupName?: string; location?: string };
          if (sum.resourceGroupName && !rgsMap.has(sum.resourceGroupName)) {
            rgsMap.set(sum.resourceGroupName, {
              name: sum.resourceGroupName,
              source: `Pipeline (${d.pipelineName})`,
              location: sum.location || "southeastasia"
            });
          }
        } catch {
          // ignore
        }
      }
    }

    for (const cs of csRows) {
      try {
        const diff = JSON.parse(cs.diffSummaryJson) as {
          mergeResult?: { mergedFiles?: Record<string, string> };
        };
        const merged = diff.mergeResult?.mergedFiles ?? {};
        for (const [fPath, content] of Object.entries(merged)) {
          if (!fPath.endsWith(".tfvars")) continue;
          const rgMatch = content.match(/resource_group_name\s*=\s*"([^"]+)"/);
          const locMatch = content.match(/location\s*=\s*"([^"]+)"/);
          if (rgMatch?.[1] && !rgsMap.has(rgMatch[1])) {
            rgsMap.set(rgMatch[1], {
              name: rgMatch[1],
              source: `Changeset (${cs.environmentCode ?? "dev"})`,
              location: locMatch?.[1] || "southeastasia"
            });
          }
          if (fPath.includes("vnet") || fPath.includes("virtualnetwork")) {
            vnets.add(fPath.replace(/^.*\//, "").replace(/\.tfvars$/, ""));
            subnets.add("snet-workload");
          }
          if (fPath.includes("networksecuritygroup") || fPath.includes("nsg")) {
            nsgs.add("nsg-workload-default");
          }
          if (fPath.includes("networkinterface") || fPath.includes("nic")) {
            nics.add("nic-workload-primary");
          }
          if (fPath.includes("publicip")) {
            publicIps.add("pip-workload-edge");
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      resourceGroups: Array.from(rgsMap.values()),
      vnets: Array.from(vnets),
      subnets: Array.from(subnets),
      nsgs: Array.from(nsgs),
      nics: Array.from(nics),
      publicIps: Array.from(publicIps),
      flociReachable: floci.reachable
    };
  });

  app.get("/api/terraform/changesets", async () => {
    const rows = await db
      .select()
      .from(generatedChangesets)
      .orderBy(desc(generatedChangesets.createdAt))
      .limit(50);
    return {
      changesets: rows.map((r) => ({
        id: r.id,
        repositoryId: r.repositoryId,
        environmentCode: r.environmentCode,
        resourceCatalogKey: r.resourceCatalogKey,
        branchName: r.branchName,
        commitStrategy: r.commitStrategy,
        status: r.status,
        createdBy: r.createdBy,
        createdAt: r.createdAt,
        diffSummary: JSON.parse(r.diffSummaryJson),
        validationReport: JSON.parse(r.validationReportJson)
      }))
    };
  });

  app.post<{ Params: { id: string } }>(
    "/api/terraform/changesets/:id/commit",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = commitChangesetSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      const data = parsed.data;

      const cs = await db
        .select()
        .from(generatedChangesets)
        .where(eq(generatedChangesets.id, request.params.id))
        .get();
      if (!cs) {
        return reply.code(404).send({ error: "Changeset not found" });
      }
      if (cs.status === "conflict_blocked") {
        return reply.code(409).send({
          error:
            "Changeset has unresolved HCL conflicts or parse errors. Resolve conflicts and re-preview before committing."
        });
      }

      const validation = JSON.parse(cs.validationReportJson) as {
        valid: boolean;
        secretScanPassed: boolean;
      };
      if (!validation.secretScanPassed || !validation.valid) {
        return reply.code(422).send({
          error: "Changeset failed validation or secret scan gates and cannot be committed."
        });
      }

      const targetBranch =
        data.strategy === "pr" ? data.targetBranch || cs.branchName : data.targetBranch || "develop";

      if (
        data.strategy === "direct_dev" &&
        (cs.environmentCode === "prd" || targetBranch === "main" || targetBranch === "master")
      ) {
        return reply.code(403).send({
          error: "Production and default-branch updates require Pull Request workflow."
        });
      }

      const diffSummary = JSON.parse(cs.diffSummaryJson) as {
        changedPaths: string[];
        mergeResult: { mergedFiles: Record<string, string> };
        stateKey: string;
      };

      const fileChanges = diffSummary.changedPaths.map((p) => ({
        path: p,
        content: diffSummary.mergeResult.mergedFiles[p]
      }));
      if (fileChanges.length === 0) {
        return reply.code(400).send({ error: "No file differences to commit." });
      }

      const { adapter, connection } = await resolveGitAdapter(db, config, data.gitConnectionId);
      const repoRef = {
        organization: data.organization || connection.organization,
        project: data.project ?? connection.project,
        repository: data.repositoryName
      };

      // Auto-create repository if it doesn't exist yet and autoCreateRepo is enabled
      if (data.autoCreateRepo !== false) {
        const existingRepos = await adapter.listRepositories(
          repoRef.organization,
          repoRef.project ?? undefined
        );
        if (!existingRepos.some((r) => r.name === data.repositoryName)) {
          const created = await adapter.createRepository({
            organization: repoRef.organization,
            project: repoRef.project ?? undefined,
            name: data.repositoryName,
            description: "Enterprise CAF/AVM workload configuration repository (.tfvars-only)",
            isPrivate: true
          });
          await db
            .insert(landingZoneRepositories)
            .values({
              id: crypto.randomUUID(),
              gitConnectionId: connection.id,
              hierarchyLevel: "level3",
              workloadKind: "app",
              repoName: created.name,
              remoteRepoId: created.id,
              defaultBranch: created.defaultBranch || "main",
              region: "asia",
              pipelineName: null,
              initializedAt: new Date().toISOString(),
              createdAt: new Date().toISOString()
            })
            .onConflictDoNothing();
        }
      }

      if (data.strategy === "pr") {
        const branches = await adapter.listBranches(repoRef);
        if (!branches.some((b) => b.name === targetBranch)) {
          await adapter.createBranch(repoRef, data.baseBranch, targetBranch);
        }
      }

      const commitMsg =
        data.commitMessage ||
        `feat(${cs.environmentCode ?? "infra"}): generate ${cs.resourceCatalogKey} via AVM`;
      const commitRes = await adapter.commitFiles(repoRef, targetBranch, commitMsg, fileChanges);

      let prResult = null;
      if (data.strategy === "pr") {
        prResult = await adapter.createPullRequest(repoRef, {
          title:
            data.prTitle ||
            `[L3][${cs.resourceCatalogKey.toUpperCase()}][${(cs.environmentCode ?? "DEV").toUpperCase()}] Add infrastructure`,
          description:
            data.prDescription ||
            `Generated by Enterprise Azure Terraform Automation Platform.\n\n- State Key: \`${diffSummary.stateKey}\`\n- Changed Files: ${diffSummary.changedPaths.join(", ")}`,
          sourceBranch: targetBranch,
          targetBranch: data.baseBranch
        });

        await db.insert(pullRequests).values({
          id: crypto.randomUUID(),
          changesetId: cs.id,
          repositoryId: cs.repositoryId,
          providerPrId: prResult.providerPrId,
          prNumber: prResult.prNumber,
          title: prResult.title,
          sourceBranch: prResult.sourceBranch,
          targetBranch: prResult.targetBranch,
          prUrl: prResult.url,
          status: prResult.status,
          lastSyncedAt: new Date().toISOString()
        });
      }

      await db
        .update(generatedChangesets)
        .set({ status: "pushed" })
        .where(eq(generatedChangesets.id, cs.id));

      await recordAuditLog(db, {
        session,
        action: "terraform.changeset.commit",
        targetType: "changeset",
        targetId: cs.id,
        outcome: "success",
        details: {
          repository: data.repositoryName,
          branch: targetBranch,
          commitSha: commitRes.commitSha,
          prNumber: prResult?.prNumber
        },
        request
      });

      return reply.code(201).send({
        commitSha: commitRes.commitSha,
        branch: targetBranch,
        pullRequest: prResult
      });
    }
  );

  app.post<{ Params: { id: string } }>(
    "/api/terraform/changesets/:id/rollback",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const body = (request.body ?? {}) as {
        gitConnectionId?: string;
        organization?: string;
        project?: string;
        repositoryName?: string;
        targetBranch?: string;
      };
      const cs = await db
        .select()
        .from(generatedChangesets)
        .where(eq(generatedChangesets.id, request.params.id))
        .get();
      if (!cs) {
        return reply.code(404).send({ error: "Changeset not found" });
      }

      const snapshot = JSON.parse(cs.rollbackSnapshotJson) as {
        baseBranch: string;
        existingFiles: Record<string, string>;
        changedPaths: string[];
      };

      const revertChanges = snapshot.changedPaths.map((p) => {
        const prev = snapshot.existingFiles[p];
        if (prev === undefined) {
          return { path: p, content: "", delete: true };
        }
        return { path: p, content: prev };
      });

      if (body.gitConnectionId && body.repositoryName) {
        const { adapter, connection } = await resolveGitAdapter(db, config, body.gitConnectionId);
        const branch = body.targetBranch || cs.branchName;
        const commitRes = await adapter.commitFiles(
          {
            organization: body.organization || connection.organization,
            project: body.project ?? connection.project,
            repository: body.repositoryName
          },
          branch,
          `revert(${cs.environmentCode ?? "infra"}): rollback changeset ${cs.id.slice(0, 8)}`,
          revertChanges
        );
        await db
          .update(generatedChangesets)
          .set({ status: "rolled_back" })
          .where(eq(generatedChangesets.id, cs.id));

        await recordAuditLog(db, {
          session,
          action: "terraform.changeset.rollback",
          targetType: "changeset",
          targetId: cs.id,
          outcome: "success",
          details: { branch, commitSha: commitRes.commitSha },
          request
        });

        return { ok: true, commitSha: commitRes.commitSha, restoredFiles: snapshot.existingFiles };
      }

      await db
        .update(generatedChangesets)
        .set({ status: "rolled_back" })
        .where(eq(generatedChangesets.id, cs.id));
      return { ok: true, restoredFiles: snapshot.existingFiles };
    }
  );
}

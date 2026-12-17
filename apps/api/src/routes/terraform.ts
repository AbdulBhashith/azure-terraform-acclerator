import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  formatEnterprisePullRequestTitle,
  formatFeatureBranchName,
  type GenerateTerraformRequest,
  type TerraformGenerationPreview
} from "@tfai/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import {
  environments,
  generatedChangesets,
  gitConnections,
  landingZoneRepositories,
  pullRequests
} from "../db/schema.js";
import { getCatalogModuleByKey } from "../services/catalog/catalog-service.js";
import { resolveGitAdapter } from "../services/git/factory.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";
import {
  resolveSharedModulesRepoUrl,
  synthesizeTerraformBundle
} from "../services/terraform/generator.js";
import { formatHclRecord, inspectHclFiles, mergeHclFiles } from "../services/terraform/hcl-bridge.js";
import { validateTerraformWorkspace } from "../services/terraform/validator.js";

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
  commitMessage: z.string().trim().optional(),
  prTitle: z.string().trim().optional(),
  prDescription: z.string().optional()
});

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

      const envRow = await db
        .select()
        .from(environments)
        .where(eq(environments.code, input.environment.toLowerCase()))
        .get();
      if (!envRow) {
        return reply.code(400).send({
          error: `Environment '${input.environment}' is not registered. Ask an administrator to register it first.`
        });
      }

      let existingFiles: Record<string, string> = { ...(input.existingFiles ?? {}) };
      let repoId = input.repositoryName ?? "local-preview";
      let sharedModulesRepoUrl: string | undefined;
      let adoProject: string | undefined;

      const lookupConn = input.gitConnectionId
        ? await db
            .select()
            .from(gitConnections)
            .where(eq(gitConnections.id, input.gitConnectionId))
            .get()
        : await db.select().from(gitConnections).get();
      if (lookupConn) {
        sharedModulesRepoUrl = resolveSharedModulesRepoUrl({
          provider: lookupConn.provider,
          organization: input.organization || lookupConn.organization,
          project: input.project ?? lookupConn.project,
          baseUrl: lookupConn.baseUrl
        });
        adoProject =
          lookupConn.provider === "azure_devops"
            ? input.project ?? lookupConn.project ?? undefined
            : undefined;
      }

      if (input.gitConnectionId && input.repositoryName && Object.keys(existingFiles).length === 0) {
        const { adapter, connection } = await resolveGitAdapter(db, config, input.gitConnectionId);
        const repoRef = {
          organization: input.organization || connection.organization,
          project: input.project ?? connection.project,
          repository: input.repositoryName
        };
        const tree = await adapter.getTree(repoRef, input.baseBranch);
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
          const fetched = await adapter.getFiles(repoRef, input.baseBranch, relevantPaths);
          for (const [k, v] of Object.entries(fetched)) {
            if (v !== null) existingFiles[k] = v;
          }
        }
        const repoRow = await db
          .select()
          .from(landingZoneRepositories)
          .where(eq(landingZoneRepositories.repoName, input.repositoryName))
          .get();
        repoId = repoRow?.id ?? `${connection.id}:${input.repositoryName}`;
      }

      const genReq: GenerateTerraformRequest = {
        catalogKey: input.catalogKey,
        level: input.level,
        workloadKind: input.workloadKind,
        application: input.application,
        region: input.region,
        azureLocation: input.azureLocation,
        environment: input.environment.toLowerCase(),
        costCenter: input.costCenter,
        component: input.component,
        sourceMode: input.sourceMode,
        properties: input.properties
      };

      const inspectionBefore = await inspectHclFiles(existingFiles, config.HCL_ENGINE_BIN);
      let synthesized;
      try {
        synthesized = synthesizeTerraformBundle(mod, genReq, {
          sharedModulesRepoUrl,
          adoProject
        });
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
      if (existingFiles["README.md"] !== undefined) {
        delete synthesized.files["README.md"];
      }
      if (existingFiles["pipelines/azure-pipelines.yml"] !== undefined) {
        delete synthesized.files["pipelines/azure-pipelines.yml"];
      }

      const mergeResult = await mergeHclFiles(
        {
          existingFiles,
          proposedFiles: synthesized.files,
          resolutionMode: input.resolutionMode,
          approvedBlockKeys: input.approvedBlockKeys
        },
        config.HCL_ENGINE_BIN
      );

      const formattedReferencedFiles = await formatHclRecord(
        synthesized.referencedModuleFiles,
        config.HCL_ENGINE_BIN
      );

      const validation = await validateTerraformWorkspace({
        files: mergeResult.mergedFiles,
        referencedModuleFiles: formattedReferencedFiles,
        region: input.region,
        azureLocation: input.azureLocation,
        environment: input.environment.toLowerCase(),
        terraformBin: config.TERRAFORM_BIN,
        hclEngineBin: config.HCL_ENGINE_BIN,
        runTerraformValidate: input.runTerraformValidate
      });

      const branchName = formatFeatureBranchName({
        application: input.application,
        region: input.region,
        environment: input.environment.toLowerCase(),
        resourceSlug: input.catalogKey
      });

      const pullRequestTitle = formatEnterprisePullRequestTitle({
        level: input.level,
        workloadKind: input.level === "level3" ? input.workloadKind ?? "app" : undefined,
        application: input.application,
        region: input.region,
        environment: input.environment.toLowerCase(),
        summary: `Add ${mod.resourceName} infrastructure`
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

      await db.insert(generatedChangesets).values({
        id: changesetId,
        repositoryId: repoId,
        workloadId: null,
        environmentCode: input.environment.toLowerCase(),
        resourceCatalogKey: input.catalogKey,
        branchName,
        commitStrategy: envRow.requiresApproval || envRow.code === "prd" ? "pr" : "pr",
        diffSummaryJson: JSON.stringify({
          changedPaths,
          mergeResult,
          existingFiles,
          stateKey: synthesized.derivedNames.stateKey,
          repositoryName: synthesized.derivedNames.repositoryName,
          pipelineName: synthesized.derivedNames.pipelineName,
          variableGroupName: synthesized.derivedNames.variableGroupName
        }),
        validationReportJson: JSON.stringify(validation),
        rollbackSnapshotJson: JSON.stringify({
          baseBranch: input.baseBranch,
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
          catalogKey: input.catalogKey,
          environment: input.environment,
          mergeStatus: mergeResult.status,
          valid: validation.valid
        },
        request
      });

      const response: TerraformGenerationPreview = {
        changesetId,
        repositoryName: synthesized.derivedNames.repositoryName,
        pipelineName: synthesized.derivedNames.pipelineName,
        variableGroupName: synthesized.derivedNames.variableGroupName,
        stateKey: synthesized.derivedNames.stateKey,
        branchName,
        pullRequestTitle,
        mergeResult,
        existingFiles,
        referencedModuleSource: synthesized.referencedModuleSource,
        referencedModuleFiles: formattedReferencedFiles,
        validation,
        inspectionBefore
      };
      return response;
    }
  );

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

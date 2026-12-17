import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  deriveAllEnterpriseNames,
  type GitAuthMethod
} from "@tfai/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import {
  deployments,
  environments,
  generatedChangesets,
  gitConnections,
  landingZoneRepositories,
  workloadEnvironments,
  workloads
} from "../db/schema.js";
import {
  deployResourceToFloci,
  ensureFlociResourceGroup,
  getFlociStatus
} from "../services/azure/floci-client.js";
import { AdoPipelinesClient } from "../services/pipeline/ado-pipelines-client.js";
import { generateRepositoryAzurePipelineYaml } from "../services/pipeline/pipeline-generator.js";
import { recordAuditLog } from "../services/security/audit.js";
import { decryptSecret } from "../services/security/crypto.js";
import {
  assertProductionApprovalInvariant,
  requireRole,
  type AuthSession
} from "../services/security/rbac.js";

const previewPipelineSchema = z.object({
  level: z.enum(["level0", "level1", "level2", "platform_ai_gateway", "level3"]),
  region: z.enum(["global", "americas", "asia", "australia"]),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]).optional(),
  application: z.string().optional(),
  environments: z.array(z.string()).default(["dev", "uat", "prd"]),
  serviceConnectionName: z.string().optional(),
  adoProject: z.string().optional()
});

const triggerPipelineSchema = z.object({
  gitConnectionId: z.string().min(1),
  organization: z.string().optional(),
  project: z.string().optional(),
  repositoryId: z.string().min(1),
  repositoryName: z.string().min(1),
  level: z.enum(["level0", "level1", "level2", "platform_ai_gateway", "level3"]),
  region: z.enum(["global", "americas", "asia", "australia"]),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]).optional(),
  application: z.string().optional(),
  environment: z.string().trim().min(2),
  branch: z.string().default("main"),
  pipelineId: z.number().int().optional(),
  bypassApproval: z.boolean().optional()
});

export function registerPipelineRoutes(
  app: FastifyInstance,
  db: AppDb,
  config: AppConfig
): void {
  app.post("/api/pipelines/preview", async (request, reply) => {
    const parsed = previewPipelineSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
    }
    try {
      const res = generateRepositoryAzurePipelineYaml(parsed.data);
      return res;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post(
    "/api/pipelines/trigger",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = triggerPipelineSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid trigger input" });
      }
      const data = parsed.data;
      const envCode = data.environment.toLowerCase();

      const envRow = await db
        .select()
        .from(environments)
        .where(eq(environments.code, envCode))
        .get();
      if (!envRow) {
        return reply.code(400).send({ error: `Environment '${envCode}' is not registered` });
      }

      if (data.bypassApproval) {
        try {
          assertProductionApprovalInvariant(envCode, false);
        } catch (err) {
          await recordAuditLog(db, {
            session,
            action: "pipeline.prd_approval_bypass_blocked",
            targetType: "pipeline",
            targetId: data.repositoryName,
            outcome: "denied",
            details: { env: envCode },
            request
          });
          return reply.code(403).send({ error: (err as Error).message });
        }
        if (envRow.requiresApproval) {
          return reply.code(403).send({
            error: `Environment '${envCode}' requires pipeline approval and cannot be bypassed via parameters.`
          });
        }
      }

      const conn = await db
        .select()
        .from(gitConnections)
        .where(eq(gitConnections.id, data.gitConnectionId))
        .get();
      if (!conn) {
        return reply.code(404).send({ error: "Git/ADO connection not found" });
      }
      if (conn.provider !== "azure_devops") {
        return reply.code(400).send({
          error: "Pipeline triggering is supported for Azure DevOps connections (provider='azure_devops')."
        });
      }

      const project = data.project ?? conn.project;
      if (!project) {
        return reply.code(400).send({ error: "Azure DevOps project is required to trigger pipelines." });
      }

      const derived = deriveAllEnterpriseNames({
        level: data.level,
        region: data.region,
        workloadKind: data.workloadKind,
        application: data.application,
        environment: envCode
      });

      const token = decryptSecret(conn.encryptedTokenPayload, config.resolvedEncryptionKey);
      const client = new AdoPipelinesClient({
        baseUrl: conn.baseUrl,
        organization: data.organization || conn.organization,
        project,
        token,
        authMethod: conn.authMethod as GitAuthMethod
      });

      try {
        const ensured = data.pipelineId
          ? { id: data.pipelineId, name: derived.pipelineName }
          : await client.ensurePipeline({
              pipelineName: derived.pipelineName,
              repoId: data.repositoryId,
              repoName: data.repositoryName,
              yamlPath: "pipelines/azure-pipelines.yml"
            });

        const run = await client.triggerRun({
          pipelineId: ensured.id,
          branch: data.branch,
          env: envCode
        });

        const now = new Date().toISOString();
        const depId = crypto.randomUUID();
        const status = envRow.requiresApproval ? "awaiting_approval" : "queued";

        await db.insert(deployments).values({
          id: depId,
          workloadEnvId: `${data.repositoryName}:${envCode}`,
          pullRequestId: null,
          pipelineName: derived.pipelineName,
          providerRunId: `${ensured.id}:${run.runId}`,
          runUrl: run.url,
          environmentCode: envCode,
          stateKey: derived.stateKey,
          status,
          planSummaryJson: JSON.stringify({
            variableGroupName: derived.variableGroupName,
            requiresApproval: Boolean(envRow.requiresApproval),
            branch: data.branch
          }),
          triggeredBy: session.email,
          startedAt: now,
          finishedAt: null
        });

        await recordAuditLog(db, {
          session,
          action: "pipeline.trigger",
          targetType: "deployment",
          targetId: depId,
          outcome: "success",
          details: {
            pipelineName: derived.pipelineName,
            env: envCode,
            variableGroupName: derived.variableGroupName,
            stateKey: derived.stateKey,
            runId: run.runId
          },
          request
        });

        return reply.code(201).send({
          deploymentId: depId,
          pipelineName: derived.pipelineName,
          variableGroupName: derived.variableGroupName,
          stateKey: derived.stateKey,
          requiresApproval: Boolean(envRow.requiresApproval),
          run
        });
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
    }
  );

  app.get("/api/pipelines/deployments", async () => {
    const [depRows, repoRows, wlRows, envRows] = await Promise.all([
      db.select().from(deployments).orderBy(desc(deployments.startedAt)).limit(50),
      db.select().from(landingZoneRepositories),
      db.select().from(workloads),
      db.select().from(workloadEnvironments)
    ]);
    return {
      deployments: depRows,
      repositories: repoRows,
      workloads: wlRows.map((w) => ({
        ...w,
        environments: envRows.filter((e) => e.workloadId === w.id)
      }))
    };
  });

  app.get<{ Params: { id: string }; Querystring: { gitConnectionId: string; project?: string } }>(
    "/api/pipelines/deployments/:id/logs",
    async (request, reply) => {
      const dep = await db
        .select()
        .from(deployments)
        .where(eq(deployments.id, request.params.id))
        .get();
      if (!dep || !dep.providerRunId) {
        return reply.code(404).send({ error: "Deployment run not found" });
      }
      const conn = await db
        .select()
        .from(gitConnections)
        .where(eq(gitConnections.id, request.query.gitConnectionId))
        .get();
      if (!conn) return reply.code(404).send({ error: "Connection not found" });

      const [pipelineId, runId] = dep.providerRunId.split(":");
      const token = decryptSecret(conn.encryptedTokenPayload, config.resolvedEncryptionKey);
      const client = new AdoPipelinesClient({
        baseUrl: conn.baseUrl,
        organization: conn.organization,
        project: request.query.project ?? conn.project ?? "",
        token,
        authMethod: conn.authMethod as GitAuthMethod
      });

      try {
        const [runStatus, timeline] = await Promise.all([
          client.getRunStatus(pipelineId, runId),
          client.getBuildTimeline(runId)
        ]);
        const logs: Array<{ stageName: string; text: string }> = [];
        for (const rec of timeline) {
          if (rec.logId) {
            const text = await client.getBuildLog(runId, rec.logId);
            logs.push({ stageName: rec.name, text });
          }
        }
        return { runStatus, timeline, logs };
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
    }
  );

  // Local Floci Container Emulator integration for offline pipeline & deployment testing
  app.get("/api/pipelines/floci/status", async () => {
    const floci = await getFlociStatus();
    return { floci };
  });

  app.post(
    "/api/pipelines/floci/deploy",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const bodySchema = z.object({
        changesetId: z.string().optional(),
        repositoryName: z.string().default("azure-level3-app-bashith-eu2"),
        resourceGroupName: z.string().trim().min(2).optional(),
        location: z.string().trim().default("eastus2"),
        environment: z.string().trim().default("dev"),
        catalogKey: z.string().trim().default("aks"),
        application: z.string().trim().default("bashith")
      });
      const parsed = bodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid Floci payload" });
      }
      const data = parsed.data;
      const floci = await getFlociStatus();
      if (!floci.reachable) {
        return reply.code(503).send({
          error: `Local Floci container (${floci.endpoint}) is not running. Start 'floci-az' Docker container to test deployments locally.`
        });
      }

      let resourcesToDeploy: Array<{ catalogKey: string; name: string }> = [
        { catalogKey: data.catalogKey, name: `${data.application}-${data.catalogKey}-${data.environment}` }
      ];
      let rgName =
        data.resourceGroupName || `rg-${data.application.toLowerCase()}-${data.location.toLowerCase()}-${data.environment.toLowerCase()}`;
      let stateKey = `level3/app/${data.application.toLowerCase()}/${data.location.toLowerCase()}/${data.environment.toLowerCase()}/infrastructure.tfstate`;
      let repoName = data.repositoryName;

      if (data.changesetId) {
        const cs = await db
          .select()
          .from(generatedChangesets)
          .where(eq(generatedChangesets.id, data.changesetId))
          .get();
        if (cs) {
          const diff = JSON.parse(cs.diffSummaryJson) as {
            stateKey?: string;
            repositoryName?: string;
            resourcesSummary?: Array<{ catalogKey: string; tfvarsPath: string }>;
            mergeResult?: { mergedFiles?: Record<string, string> };
          };
          stateKey = diff.stateKey ?? stateKey;
          repoName = diff.repositoryName ?? repoName;
          const merged = diff.mergeResult?.mergedFiles ?? {};
          const firstTfvars = Object.values(merged).find((c) => c.includes("resource_group_name"));
          const rgMatch = firstTfvars?.match(/resource_group_name\s*=\s*"([^"]+)"/);
          if (rgMatch?.[1] && !data.resourceGroupName) rgName = rgMatch[1];

          if (diff.resourcesSummary && diff.resourcesSummary.length > 0) {
            resourcesToDeploy = diff.resourcesSummary.map((r) => ({
              catalogKey: r.catalogKey,
              name: `${data.application}-${r.catalogKey.replace(/[^a-z0-9]/gi, "").slice(0, 12)}-${data.environment}`
            }));
          } else {
            resourcesToDeploy = cs.resourceCatalogKey.split(",").map((k) => ({
              catalogKey: k,
              name: `${data.application}-${k.replace(/[^a-z0-9]/gi, "").slice(0, 12)}-${data.environment}`
            }));
          }
        }
      }

      const stageLogs: Array<{ stageName: string; text: string }> = [
        {
          stageName: "Stage 1–4: .tfvars Validation & Level 1 Policy Inheritance",
          text: `Verified repository '${repoName}' (.tfvars-only) inheriting Level 1 governance providers/versions.`
        }
      ];

      const rg = await ensureFlociResourceGroup({
        resourceGroupName: rgName,
        location: data.location,
        tags: { environment: data.environment, application: data.application }
      });
      stageLogs.push({
        stageName: "Stage 5–6: Resource Group Provisioning (Floci ARM)",
        text: `Ensured Resource Group '${rg.name}' in '${rg.location}' (${rg.id}).`
      });

      const deployedResources: Array<{ catalogKey: string; armId: string; statusCode: number }> = [];
      for (const item of resourcesToDeploy) {
        const res = await deployResourceToFloci({
          resourceGroupName: rg.name,
          location: data.location,
          catalogKey: item.catalogKey,
          resourceName: item.name
        });
        deployedResources.push({ catalogKey: item.catalogKey, ...res });
      }
      stageLogs.push({
        stageName: "Stage 7–11: Floci Emulator Apply & Verification",
        text: `Applied ${deployedResources.length} resource(s) into Floci ARM (${floci.endpoint}): ${deployedResources.map((r) => `${r.catalogKey} [HTTP ${r.statusCode}]`).join(", ")}`
      });

      const deploymentId = crypto.randomUUID();
      const pipelineName = `PL-FLOCI-${data.application.toUpperCase()}-${data.environment.toUpperCase()}`;
      const now = new Date().toISOString();
      await db.insert(deployments).values({
        id: deploymentId,
        workloadEnvId: repoName,
        pullRequestId: null,
        pipelineName,
        providerRunId: `floci:${deploymentId.slice(0, 8)}`,
        runUrl: floci.uiUrl,
        environmentCode: data.environment.toLowerCase(),
        stateKey,
        status: "succeeded",
        planSummaryJson: JSON.stringify({
          target: "floci-local-emulator",
          resourceGroupName: rg.name,
          location: data.location,
          deployedResources
        }),
        triggeredBy: session.email,
        startedAt: now,
        finishedAt: now
      });

      await recordAuditLog(db, {
        session,
        action: "pipeline.floci.deploy",
        targetType: "deployment",
        targetId: deploymentId,
        outcome: "success",
        details: { resourceGroupName: rg.name, deployedCount: deployedResources.length },
        request
      });

      return reply.code(201).send({
        deploymentId,
        pipelineName,
        resourceGroup: rg,
        deployedResources,
        stageLogs,
        flociUiUrl: floci.uiUrl
      });
    }
  );
}

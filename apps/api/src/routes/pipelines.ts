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
}

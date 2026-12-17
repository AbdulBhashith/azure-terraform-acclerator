import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type {
  RegionalZone,
  WorkflowProgressState,
  WorkflowStageKey,
  WorkflowStageStatus
} from "@tfai/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import {
  avmModules,
  azureConnections,
  gitConnections,
  landingZoneRepositories,
  workflowState
} from "../db/schema.js";
import { syncOfficialAvmToDatabase } from "../services/avm/avm-sync-service.js";
import { provisionBlueprintRepository } from "../services/landing-zone/hierarchy-service.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";

const SINGLETON_ID = "singleton";

async function ensureWorkflowRow(db: AppDb) {
  let row = await db
    .select()
    .from(workflowState)
    .where(eq(workflowState.id, SINGLETON_ID))
    .get();
  if (!row) {
    const now = new Date().toISOString();
    await db.insert(workflowState).values({
      id: SINGLETON_ID,
      gitConnected: false,
      subscriptionConfigured: false,
      avmSynced: false,
      level0CompletedAt: null,
      level1CompletedAt: null,
      level2CompletedAt: null,
      level3CompletedAt: null,
      selectedLevel2RegionsJson: JSON.stringify(["asia"]),
      updatedAt: now
    });
    row = (await db
      .select()
      .from(workflowState)
      .where(eq(workflowState.id, SINGLETON_ID))
      .get())!;
  }
  return row;
}

export async function computeWorkflowProgress(db: AppDb): Promise<WorkflowProgressState> {
  const row = await ensureWorkflowRow(db);
  const gitRows = await db.select().from(gitConnections);
  const azRows = await db.select().from(azureConnections);
  const modRows = await db.select({ id: avmModules.id }).from(avmModules);
  const repoRows = await db.select().from(landingZoneRepositories);

  const gitConnected = Boolean(row.gitConnected) || gitRows.some((g) => g.status === "connected");
  const subscriptionConfigured = Boolean(row.subscriptionConfigured) || azRows.length > 0;
  const sharedAvmRepoExists = repoRows.some(
    (r) => r.repoName === "azure-shared-avm-enterprise-modules"
  );
  const avmSynced = Boolean(row.avmSynced) || sharedAvmRepoExists || modRows.length > 25;

  const setupCompleted = gitConnected && avmSynced;
  const level0Completed = Boolean(row.level0CompletedAt);
  const level1Completed = Boolean(row.level1CompletedAt);
  const level2Completed = Boolean(row.level2CompletedAt);
  const level3Completed = Boolean(row.level3CompletedAt);

  const selectedLevel2Regions = JSON.parse(row.selectedLevel2RegionsJson || '["asia"]') as RegionalZone[];

  const stages: WorkflowStageStatus[] = [
    {
      key: "setup",
      title: "Setup & AVM Modules",
      completed: setupCompleted,
      unlocked: true,
      completedAt: setupCompleted ? row.updatedAt : null,
      summary: setupCompleted
        ? `Git connected & ${modRows.length} AVM modules initialized (subscription ${subscriptionConfigured ? "linked" : "optional/skipped"}).`
        : "Connect GitHub / Azure DevOps / Gitea, optionally link Azure subscription, and initialize AVM module repositories."
    },
    {
      key: "level0",
      title: "Level 0 – Initial Governance Setup",
      completed: level0Completed,
      unlocked: setupCompleted,
      completedAt: row.level0CompletedAt ?? null,
      summary: level0Completed
        ? "Foundation bootstrap & backend identity parameters verified."
        : "Define remote Terraform state backend, Key Vault, and workload identity bootstrap parameters."
    },
    {
      key: "level1",
      title: "Level 1 – Governance & Foundation",
      completed: level1Completed,
      unlocked: setupCompleted && level0Completed,
      completedAt: row.level1CompletedAt ?? null,
      summary: level1Completed
        ? "Centralized Terraform providers, version constraints, YAML policies, and RBAC established."
        : "Establish centralized Terraform providers, pinned version constraints, YAML policies, and RBAC."
    },
    {
      key: "level2",
      title: "Level 2 – Hub & Spoke Architecture",
      completed: level2Completed,
      unlocked: setupCompleted && level0Completed && level1Completed,
      completedAt: row.level2CompletedAt ?? null,
      summary: level2Completed
        ? `Regional Hub & Spoke repos configured for: ${selectedLevel2Regions.join(", ")}.`
        : "Select target Azure regions and generate regional Hub & Spoke repositories."
    },
    {
      key: "level3",
      title: "Level 3 – Workload Configuration",
      completed: level3Completed,
      unlocked: setupCompleted && level0Completed && level1Completed && level2Completed,
      completedAt: row.level3CompletedAt ?? null,
      summary: level3Completed
        ? "Workload .tfvars repository ready and PR workflow active."
        : "Configure workload/resource-specific .tfvars inheriting centralized Level 1 governance."
    }
  ];

  let currentStage: WorkflowStageKey = "setup";
  if (setupCompleted && !level0Completed) currentStage = "level0";
  else if (level0Completed && !level1Completed) currentStage = "level1";
  else if (level1Completed && !level2Completed) currentStage = "level2";
  else if (level2Completed) currentStage = "level3";

  return {
    currentStage,
    gitConnected,
    subscriptionConfigured,
    avmSynced,
    selectedLevel2Regions,
    stages
  };
}

export function registerWorkflowRoutes(app: FastifyInstance, db: AppDb, config: AppConfig) {
  app.get("/api/workflow/state", async () => {
    const progress = await computeWorkflowProgress(db);
    return { progress };
  });

  app.post(
    "/api/workflow/setup/complete-avm",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = z
        .object({
          gitConnectionId: z.string().optional(),
          organization: z.string().optional(),
          project: z.string().optional(),
          refreshFromUpstream: z.boolean().default(false),
          provisionSharedRepos: z.boolean().default(true)
        })
        .safeParse(request.body ?? {});

      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }

      const data = parsed.data;
      const syncResult = await syncOfficialAvmToDatabase(db, {
        refreshFromUpstream: data.refreshFromUpstream
      });

      const provisionedRepos: Array<{ blueprintKey: string; repository: string; url: string }> = [];
      let gitConnId = data.gitConnectionId;
      if (!gitConnId) {
        const firstConn = await db.select().from(gitConnections).get();
        gitConnId = firstConn?.id;
      }

      if (gitConnId && data.provisionSharedRepos) {
        for (const bp of ["shared-avm", "shared-pipelines"] as const) {
          try {
            const res = await provisionBlueprintRepository(db, config, {
              gitConnectionId: gitConnId,
              blueprintKey: bp,
              organization: data.organization,
              project: data.project,
              consentMirrorAllAvm: true
            });
            provisionedRepos.push({
              blueprintKey: bp,
              repository: res.repository.name,
              url: res.repository.url
            });
          } catch (err) {
            return reply.code(502).send({
              error: `Failed to initialize ${bp} repository: ${(err as Error).message}`
            });
          }
        }
      }

      const now = new Date().toISOString();
      await ensureWorkflowRow(db);
      await db
        .update(workflowState)
        .set({
          gitConnected: Boolean(gitConnId),
          avmSynced: true,
          updatedAt: now
        })
        .where(eq(workflowState.id, SINGLETON_ID));

      await recordAuditLog(db, {
        session,
        action: "workflow.setup.avm_complete",
        targetType: "workflow",
        targetId: "setup",
        outcome: "success",
        details: { syncResult, provisionedReposCount: provisionedRepos.length },
        request
      });

      const progress = await computeWorkflowProgress(db);
      return { progress, syncResult, provisionedRepos };
    }
  );

  app.post<{ Params: { stage: string } }>(
    "/api/workflow/stage/:stage/complete",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const stage = request.params.stage as WorkflowStageKey;
      if (!["level0", "level1", "level2", "level3"].includes(stage)) {
        return reply.code(400).send({ error: `Unsupported workflow stage '${stage}'.` });
      }

      const body = z
        .object({
          gitConnectionId: z.string().optional(),
          organization: z.string().optional(),
          project: z.string().optional(),
          provisionRepos: z.boolean().default(true),
          storageAccountName: z.string().optional(),
          federatedSubject: z.string().optional(),
          regions: z.array(z.enum(["americas", "asia", "australia"])).optional(),
          includeAiGateways: z.boolean().default(false)
        })
        .safeParse(request.body ?? {});

      if (!body.success) {
        return reply.code(400).send({ error: body.error.issues[0]?.message ?? "Invalid payload" });
      }
      const data = body.data;
      const before = await computeWorkflowProgress(db);

      if (!before.gitConnected || !before.avmSynced) {
        return reply.code(409).send({
          error: "Complete initial Git connection and AVM Module repository setup first."
        });
      }
      if (stage === "level1" && !before.stages.find((s) => s.key === "level0")?.completed) {
        return reply.code(409).send({
          error: "Complete Level 0 – Initial Governance Setup before advancing to Level 1."
        });
      }
      if (
        stage === "level2" &&
        (!before.stages.find((s) => s.key === "level0")?.completed ||
          !before.stages.find((s) => s.key === "level1")?.completed)
      ) {
        return reply.code(409).send({
          error: "Complete Level 0 and Level 1 before configuring Level 2 Hub & Spoke Architecture."
        });
      }
      if (stage === "level3" && !before.stages.find((s) => s.key === "level2")?.completed) {
        return reply.code(409).send({
          error: "Complete Level 2 Hub & Spoke setup before configuring Level 3 workloads."
        });
      }

      let gitConnId = data.gitConnectionId;
      if (!gitConnId) {
        const firstConn = await db.select().from(gitConnections).get();
        gitConnId = firstConn?.id;
      }

      const provisioned: Array<{ blueprintKey: string; repository: string; url: string }> = [];

      if (data.provisionRepos && gitConnId) {
        const targetBlueprints: string[] = [];
        if (stage === "level0") targetBlueprints.push("level0");
        if (stage === "level1") targetBlueprints.push("level1");
        if (stage === "level2") {
          const regions = data.regions && data.regions.length > 0 ? data.regions : ["asia"];
          for (const r of regions) {
            targetBlueprints.push(`level2-${r}`);
            if (data.includeAiGateways) {
              targetBlueprints.push(`ai-gateway-${r}`);
            }
          }
        }

        for (const bp of targetBlueprints) {
          const res = await provisionBlueprintRepository(db, config, {
            gitConnectionId: gitConnId,
            blueprintKey: bp,
            organization: data.organization,
            project: data.project,
            storageAccountName: data.storageAccountName,
            federatedSubject: data.federatedSubject
          });
          provisioned.push({
            blueprintKey: bp,
            repository: res.repository.name,
            url: res.repository.url
          });
        }
      }

      const now = new Date().toISOString();
      const patch: Partial<typeof workflowState.$inferInsert> = { updatedAt: now };
      if (stage === "level0") patch.level0CompletedAt = now;
      if (stage === "level1") patch.level1CompletedAt = now;
      if (stage === "level2") {
        patch.level2CompletedAt = now;
        if (data.regions && data.regions.length > 0) {
          patch.selectedLevel2RegionsJson = JSON.stringify(data.regions);
        }
      }
      if (stage === "level3") patch.level3CompletedAt = now;

      await db.update(workflowState).set(patch).where(eq(workflowState.id, SINGLETON_ID));

      await recordAuditLog(db, {
        session,
        action: `workflow.stage.${stage}.complete`,
        targetType: "workflow",
        targetId: stage,
        outcome: "success",
        details: { regions: data.regions, provisionedCount: provisioned.length },
        request
      });

      const progress = await computeWorkflowProgress(db);
      return { progress, provisioned };
    }
  );

  app.post(
    "/api/workflow/reset",
    { preHandler: requireRole("developer") },
    async (request) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const now = new Date().toISOString();
      await ensureWorkflowRow(db);
      await db
        .update(workflowState)
        .set({
          level0CompletedAt: null,
          level1CompletedAt: null,
          level2CompletedAt: null,
          level3CompletedAt: null,
          updatedAt: now
        })
        .where(eq(workflowState.id, SINGLETON_ID));

      await recordAuditLog(db, {
        session,
        action: "workflow.reset",
        targetType: "workflow",
        targetId: "singleton",
        outcome: "success",
        details: {},
        request
      });

      return { progress: await computeWorkflowProgress(db) };
    }
  );
}

import type { FastifyInstance } from "fastify";
import { desc } from "drizzle-orm";
import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import { landingZoneRepositories, workloadEnvironments, workloads } from "../db/schema.js";
import {
  getEnterpriseHierarchyBlueprints,
  provisionBatchBlueprintRepositories,
  provisionBlueprintRepository,
  registerWorkloadWithEnvironment
} from "../services/landing-zone/hierarchy-service.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";

const provisionSchema = z.object({
  gitConnectionId: z.string().min(1),
  blueprintKey: z.string().min(1),
  organization: z.string().optional(),
  project: z.string().optional(),
  createPullRequest: z.boolean().default(true),
  storageAccountName: z.string().optional(),
  federatedSubject: z.string().optional(),
  consentMirrorAllAvm: z.boolean().optional()
});

const batchProvisionSchema = z.object({
  gitConnectionId: z.string().min(1),
  blueprintKeys: z.array(z.string().min(1)).min(1).max(20),
  organization: z.string().optional(),
  project: z.string().optional(),
  createPullRequest: z.boolean().default(false),
  storageAccountName: z.string().optional(),
  federatedSubject: z.string().optional(),
  consentMirrorAllAvm: z.boolean().default(true)
});

const registerWorkloadSchema = z.object({
  gitConnectionId: z.string().min(1),
  application: z.string().trim().min(2),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]),
  region: z.enum(["americas", "asia", "australia"]),
  environment: z.string().trim().min(2),
  architecturePattern: z
    .enum(["enterprise_avm", "agent_lz_ailz_integrated", "agent_lz_standalone", "aiml_ptn"])
    .default("enterprise_avm"),
  azureConnectionId: z.string().optional(),
  aiGatewayRepoId: z.string().optional(),
  failoverGatewayRepoId: z.string().optional()
});

export function registerLandingZoneRoutes(
  app: FastifyInstance,
  db: AppDb,
  config: AppConfig
): void {
  app.get("/api/landing-zones/hierarchy", async () => {
    const [repos, wlRows, envRows] = await Promise.all([
      db.select().from(landingZoneRepositories).orderBy(desc(landingZoneRepositories.createdAt)),
      db.select().from(workloads).orderBy(desc(workloads.createdAt)),
      db.select().from(workloadEnvironments)
    ]);

    const blueprints = getEnterpriseHierarchyBlueprints().map((bp) => {
      const linked = repos.find((r) => r.repoName === bp.repoName) ?? null;
      return { ...bp, initialized: Boolean(linked), repositoryRecord: linked };
    });

    return {
      blueprints,
      repositories: repos,
      workloads: wlRows.map((w) => ({
        ...w,
        environments: envRows.filter((e) => e.workloadId === w.id)
      }))
    };
  });

  app.post(
    "/api/landing-zones/repositories/provision",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = provisionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      try {
        const res = await provisionBlueprintRepository(db, config, parsed.data);
        await recordAuditLog(db, {
          session,
          action: "landing_zone.repository.provision",
          targetType: "repository",
          targetId: res.repository.name,
          outcome: "success",
          details: { blueprintKey: parsed.data.blueprintKey, changedFilesCount: res.changedFilesCount },
          request
        });
        return reply.code(201).send(res);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    "/api/landing-zones/repositories/provision-batch",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = batchProvisionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      try {
        const res = await provisionBatchBlueprintRepositories(db, config, parsed.data);
        await recordAuditLog(db, {
          session,
          action: "landing_zone.repository.provision_batch",
          targetType: "repository_batch",
          targetId: parsed.data.gitConnectionId,
          outcome: res.failedCount === 0 ? "success" : "error",
          details: {
            requestedCount: parsed.data.blueprintKeys.length,
            succeededCount: res.succeededCount,
            failedCount: res.failedCount
          },
          request
        });
        return reply.code(201).send(res);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    "/api/landing-zones/workloads",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = registerWorkloadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      try {
        const result = await registerWorkloadWithEnvironment(db, parsed.data);
        await recordAuditLog(db, {
          session,
          action: "landing_zone.workload.register",
          targetType: "workload",
          targetId: result.derived.repositoryName,
          outcome: "success",
          details: {
            environment: parsed.data.environment,
            stateKey: result.derived.stateKey
          },
          request
        });
        return reply.code(201).send(result);
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );
}

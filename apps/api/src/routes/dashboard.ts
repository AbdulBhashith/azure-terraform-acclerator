import type { FastifyInstance } from "fastify";
import { asc, desc, eq } from "drizzle-orm";
import type { DashboardSummary, EnterpriseRegion, GitProviderType, HierarchyLevel, Level3WorkloadKind, UserRole } from "@tfai/shared";
import type { AppDb } from "../db/database.js";
import {
  auditLogs,
  azureConnections,
  deployments,
  environments,
  generatedChangesets,
  gitConnections,
  landingZoneRepositories,
  pullRequests,
  workloads
} from "../db/schema.js";

export function registerDashboardRoutes(app: FastifyInstance, db: AppDb): void {
  app.get("/api/dashboard", async (): Promise<DashboardSummary> => {
    const [gitRows, azRows, repoRows, envRows, prRows, depRows, csRows, wlRows, auditRows] =
      await Promise.all([
        db.select().from(gitConnections),
        db.select().from(azureConnections),
        db.select().from(landingZoneRepositories),
        db.select().from(environments).orderBy(asc(environments.sortOrder)),
        db.select().from(pullRequests).where(eq(pullRequests.status, "open")),
        db.select().from(deployments),
        db.select().from(generatedChangesets).where(eq(generatedChangesets.status, "validated")),
        db.select().from(workloads),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(20)
      ]);

    return {
      gitConnections: gitRows.map((g) => ({
        id: g.id,
        provider: g.provider as GitProviderType,
        authMethod: g.authMethod as "github_app" | "oauth" | "ado_oauth" | "pat_encrypted",
        organization: g.organization,
        project: g.project,
        baseUrl: g.baseUrl,
        scopes: JSON.parse(g.scopesJson) as string[],
        status: g.status as "connected" | "error" | "pending",
        lastValidatedAt: g.lastValidatedAt,
        createdAt: g.createdAt
      })),
      azureConnections: azRows.map((a) => ({
        id: a.id,
        tenantId: a.tenantId,
        subscriptionId: a.subscriptionId,
        subscriptionName: a.subscriptionName,
        authMode: a.authMode as "wif_oidc" | "managed_identity" | "service_connection",
        serviceConnectionName: a.serviceConnectionName,
        backendResourceGroup: a.backendResourceGroup,
        backendStorageAccount: a.backendStorageAccount,
        backendContainerName: a.backendContainerName,
        status: a.status as "connected" | "unverified" | "error",
        createdAt: a.createdAt
      })),
      repositories: repoRows.map((r) => ({
        id: r.id,
        gitConnectionId: r.gitConnectionId,
        hierarchyLevel: r.hierarchyLevel as HierarchyLevel,
        workloadKind: (r.workloadKind as Level3WorkloadKind | null) ?? null,
        repoName: r.repoName,
        remoteRepoId: r.remoteRepoId,
        defaultBranch: r.defaultBranch,
        region: r.region as EnterpriseRegion,
        pipelineName: r.pipelineName,
        initializedAt: r.initializedAt,
        createdAt: r.createdAt
      })),
      environments: envRows.map((e) => ({
        id: e.id,
        code: e.code,
        displayName: e.displayName,
        requiresApproval: Boolean(e.requiresApproval),
        isLockedApproval: Boolean(e.isLockedApproval),
        protectedBranchOnly: Boolean(e.protectedBranchOnly),
        sortOrder: e.sortOrder,
        createdAt: e.createdAt
      })),
      metrics: {
        totalRepositories: repoRows.length,
        pendingPullRequests: prRows.length,
        recentDeployments: depRows.length,
        validatedConfigurations: csRows.length,
        aiGatewaysCount: repoRows.filter((r) => r.hierarchyLevel === "platform_ai_gateway").length,
        aiWorkloadsCount: wlRows.filter((w) => w.workloadType.startsWith("ai")).length
      },
      recentAuditLogs: auditRows.map((log) => ({
        id: log.id,
        actorEmail: log.actorEmail,
        actorRole: log.actorRole as UserRole,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        outcome: log.outcome as "success" | "denied" | "error",
        details: JSON.parse(log.detailsJson) as Record<string, unknown>,
        createdAt: log.createdAt
      }))
    };
  });
}

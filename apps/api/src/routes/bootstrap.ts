import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc } from "drizzle-orm";
import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import { azureConnections, bootstrapRuns } from "../db/schema.js";
import {
  inspectActiveAzureSession,
  listAzureSubscriptions
} from "../services/azure/azure-cli-service.js";
import { runLevel0Bootstrap } from "../services/bootstrap/bootstrap-service.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";

const azureConnSchema = z.object({
  tenantId: z.string().uuid().or(z.string().min(4)),
  subscriptionId: z.string().uuid().or(z.string().min(4)),
  subscriptionName: z.string().trim().min(2),
  authMode: z.enum(["wif_oidc", "managed_identity", "service_connection"]).default("wif_oidc"),
  serviceConnectionName: z.string().optional(),
  backendResourceGroup: z.string().optional(),
  backendStorageAccount: z.string().optional(),
  backendContainerName: z.string().default("tfstate")
});

const startBootstrapSchema = z.object({
  subscriptionId: z.string().min(4),
  tenantId: z.string().min(4),
  location: z.string().default("southeastasia"),
  storageAccountName: z
    .string()
    .trim()
    .regex(/^[a-z0-9]{3,24}$/, "Storage account name must be 3-24 lowercase alphanumeric chars"),
  stateContainerName: z.string().default("tfstate"),
  resourceGroupName: z.string().default("rg-level0-bootstrap-southeastasia"),
  federatedIssuer: z.string().default("https://token.actions.githubusercontent.com"),
  federatedSubject: z.string().default("repo:enterprise/azure-level0-bootstrap:ref:refs/heads/main"),
  gitConnectionId: z.string().optional(),
  executeLiveAzureApply: z.boolean().default(false),
  seedEnterpriseRepositories: z.boolean().default(false)
});

export function registerBootstrapRoutes(
  app: FastifyInstance,
  db: AppDb,
  config: AppConfig
): void {
  app.get("/api/azure/status", async () => {
    const sessionStatus = await inspectActiveAzureSession();
    const subscriptions = sessionStatus.authenticated
      ? await listAzureSubscriptions().catch(() => [])
      : [];
    const saved = await db
      .select()
      .from(azureConnections)
      .orderBy(desc(azureConnections.createdAt));
    return { ...sessionStatus, subscriptions, connections: saved };
  });

  app.post(
    "/api/azure/connections",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = azureConnSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      const azCheck = await inspectActiveAzureSession();
      const verifiedMatch =
        azCheck.authenticated && azCheck.account?.id === parsed.data.subscriptionId;

      const id = crypto.randomUUID();
      const row = {
        id,
        tenantId: parsed.data.tenantId,
        subscriptionId: parsed.data.subscriptionId,
        subscriptionName: parsed.data.subscriptionName,
        authMode: parsed.data.authMode,
        serviceConnectionName: parsed.data.serviceConnectionName ?? null,
        backendResourceGroup: parsed.data.backendResourceGroup ?? null,
        backendStorageAccount: parsed.data.backendStorageAccount ?? null,
        backendContainerName: parsed.data.backendContainerName,
        status: verifiedMatch ? "connected" : "unverified",
        createdAt: new Date().toISOString()
      };
      await db.insert(azureConnections).values(row);

      await recordAuditLog(db, {
        session,
        action: "azure.connection.register",
        targetType: "azure_connection",
        targetId: parsed.data.subscriptionId,
        outcome: "success",
        details: { authMode: parsed.data.authMode, verifiedLive: verifiedMatch },
        request
      });
      return reply.code(201).send({ connection: row, liveAzureVerified: verifiedMatch });
    }
  );

  app.get("/api/bootstrap/runs", async () => {
    const rows = await db.select().from(bootstrapRuns).orderBy(desc(bootstrapRuns.startedAt)).limit(20);
    return {
      runs: rows.map((r) => ({
        ...r,
        logs: JSON.parse(r.logsJson) as Array<{ stage: string; timestamp: string; message: string }>
      }))
    };
  });

  app.post(
    "/api/bootstrap/start",
    { preHandler: requireRole("admin") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = startBootstrapSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      try {
        const result = await runLevel0Bootstrap(db, config, parsed.data);
        await recordAuditLog(db, {
          session,
          action: "bootstrap.level0.run",
          targetType: "subscription",
          targetId: parsed.data.subscriptionId,
          outcome: "success",
          details: { status: result.status, seededRepos: result.seededRepos },
          request
        });
        return reply.code(201).send(result);
      } catch (err) {
        await recordAuditLog(db, {
          session,
          action: "bootstrap.level0.run",
          targetType: "subscription",
          targetId: parsed.data.subscriptionId,
          outcome: "error",
          details: { error: (err as Error).message },
          request
        });
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );
}

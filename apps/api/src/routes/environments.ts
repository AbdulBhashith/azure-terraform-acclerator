import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { environmentCodeSchema } from "@tfai/shared";
import type { AppDb } from "../db/database.js";
import { environments } from "../db/schema.js";
import { recordAuditLog } from "../services/security/audit.js";
import {
  assertProductionApprovalInvariant,
  requireRole,
  type AuthSession
} from "../services/security/rbac.js";

const createEnvSchema = z.object({
  code: environmentCodeSchema,
  displayName: z.string().trim().min(2).max(60),
  requiresApproval: z.boolean().default(false),
  protectedBranchOnly: z.boolean().default(false)
});

const patchEnvSchema = z.object({
  requiresApproval: z.boolean()
});

export function registerEnvironmentRoutes(app: FastifyInstance, db: AppDb): void {
  app.get("/api/environments", async () => {
    const rows = await db.select().from(environments).orderBy(asc(environments.sortOrder));
    return {
      environments: rows.map((e) => ({
        id: e.id,
        code: e.code,
        displayName: e.displayName,
        requiresApproval: Boolean(e.requiresApproval),
        isLockedApproval: Boolean(e.isLockedApproval),
        protectedBranchOnly: Boolean(e.protectedBranchOnly),
        sortOrder: e.sortOrder,
        createdAt: e.createdAt
      }))
    };
  });

  app.post(
    "/api/environments",
    { preHandler: requireRole("admin") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession;
      const parsed = createEnvSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid environment" });
      }
      const existing = await db
        .select()
        .from(environments)
        .where(eq(environments.code, parsed.data.code))
        .get();
      if (existing) {
        return reply.code(409).send({ error: `Environment '${parsed.data.code}' already exists` });
      }

      const row = {
        id: `env-${parsed.data.code}-${crypto.randomUUID().slice(0, 6)}`,
        code: parsed.data.code,
        displayName: parsed.data.displayName,
        requiresApproval: parsed.data.requiresApproval,
        isLockedApproval: parsed.data.code === "prd",
        protectedBranchOnly: parsed.data.protectedBranchOnly,
        sortOrder: 50,
        createdAt: new Date().toISOString()
      };
      await db.insert(environments).values(row);
      await recordAuditLog(db, {
        session,
        action: "environment.create",
        targetType: "environment",
        targetId: row.code,
        outcome: "success",
        details: { displayName: row.displayName, requiresApproval: row.requiresApproval },
        request
      });
      return reply.code(201).send({ environment: row });
    }
  );

  app.patch<{ Params: { code: string } }>(
    "/api/environments/:code",
    { preHandler: requireRole("admin") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession;
      const code = request.params.code.trim().toLowerCase();
      const parsed = patchEnvSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid approval payload" });
      }

      const existing = await db.select().from(environments).where(eq(environments.code, code)).get();
      if (!existing) {
        return reply.code(404).send({ error: `Environment '${code}' not found` });
      }

      try {
        assertProductionApprovalInvariant(code, parsed.data.requiresApproval);
        if (existing.isLockedApproval && !parsed.data.requiresApproval) {
          throw new Error(`Approval gate for '${code}' is locked by enterprise policy.`);
        }
      } catch (err) {
        await recordAuditLog(db, {
          session,
          action: "environment.approval.bypass_attempt",
          targetType: "environment",
          targetId: code,
          outcome: "denied",
          details: { attemptedRequiresApproval: parsed.data.requiresApproval },
          request
        });
        return reply.code(403).send({ error: (err as Error).message });
      }

      await db
        .update(environments)
        .set({ requiresApproval: parsed.data.requiresApproval })
        .where(eq(environments.id, existing.id));

      await recordAuditLog(db, {
        session,
        action: "environment.update",
        targetType: "environment",
        targetId: code,
        outcome: "success",
        details: { requiresApproval: parsed.data.requiresApproval },
        request
      });

      return {
        environment: {
          ...existing,
          requiresApproval: parsed.data.requiresApproval
        }
      };
    }
  );
}

import type { FastifyInstance } from "fastify";
import { desc } from "drizzle-orm";
import type { UserRole } from "@tfai/shared";
import type { AppDb } from "../db/database.js";
import { auditLogs } from "../db/schema.js";

export function registerAuditRoutes(app: FastifyInstance, db: AppDb): void {
  app.get("/api/audit-logs", async () => {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
    return {
      logs: rows.map((row) => ({
        id: row.id,
        actorEmail: row.actorEmail,
        actorRole: row.actorRole as UserRole,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        outcome: row.outcome as "success" | "denied" | "error",
        details: JSON.parse(row.detailsJson) as Record<string, unknown>,
        createdAt: row.createdAt
      }))
    };
  });
}

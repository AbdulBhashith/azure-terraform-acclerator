import crypto from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { UserRole } from "@tfai/shared";
import type { AppDb } from "../../db/database.js";
import { auditLogs } from "../../db/schema.js";
import { redactSecrets } from "./crypto.js";
import type { AuthSession } from "./rbac.js";

export async function recordAuditLog(
  db: AppDb,
  params: {
    session?: AuthSession;
    actorEmail?: string;
    actorRole?: UserRole;
    action: string;
    targetType: string;
    targetId: string;
    outcome: "success" | "denied" | "error";
    details?: Record<string, unknown>;
    request?: FastifyRequest;
  }
): Promise<void> {
  const sanitizedDetails = redactSecrets(JSON.stringify(params.details ?? {}));
  await db.insert(auditLogs).values({
    id: crypto.randomUUID(),
    actorEmail: params.session?.email ?? params.actorEmail ?? "anonymous",
    actorRole: params.session?.role ?? params.actorRole ?? "viewer",
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    outcome: params.outcome,
    detailsJson: sanitizedDetails,
    ipAddress: params.request?.ip ?? null,
    createdAt: new Date().toISOString()
  });
}

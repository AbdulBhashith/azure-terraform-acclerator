import type { FastifyInstance } from "fastify";
import type { AppDb } from "../db/database.js";
import {
  getCatalogModuleByKey,
  listCatalogModules,
  loadEnterpriseGuardrails,
  registerCatalogModule,
  syncCatalogFromDisk
} from "../services/catalog/catalog-service.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";

export function registerCatalogRoutes(app: FastifyInstance, db: AppDb): void {
  app.get<{ Querystring: { category?: string; search?: string } }>(
    "/api/catalog/modules",
    async (request) => {
      const modules = await listCatalogModules(db, {
        category: request.query.category,
        search: request.query.search
      });
      return { modules };
    }
  );

  app.get<{ Params: { key: string } }>("/api/catalog/modules/:key", async (request, reply) => {
    const mod = await getCatalogModuleByKey(db, request.params.key);
    if (!mod) return reply.code(404).send({ error: `Catalog module '${request.params.key}' not found` });
    return { module: mod };
  });

  app.post(
    "/api/catalog/modules",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      try {
        const mod = await registerCatalogModule(db, request.body);
        await recordAuditLog(db, {
          session,
          action: "catalog.module.register",
          targetType: "avm_module",
          targetId: mod.catalogKey,
          outcome: "success",
          details: { avmSource: mod.avmSource, pinnedVersion: mod.pinnedVersion },
          request
        });
        return reply.code(201).send({ module: mod });
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    "/api/catalog/sync",
    { preHandler: requireRole("platform_engineer") },
    async () => {
      const count = await syncCatalogFromDisk(db);
      return { syncedCount: count };
    }
  );

  app.get("/api/catalog/policies", async () => {
    return { guardrails: loadEnterpriseGuardrails() };
  });
}

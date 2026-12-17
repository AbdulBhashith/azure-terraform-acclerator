import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import type { AppConfig } from "./config/env.js";
import type { DatabaseContext } from "./db/database.js";
import { initializeDatabase } from "./db/database.js";
import { seedBaselineData } from "./db/seed.js";
import { syncCatalogFromDisk } from "./services/catalog/catalog-service.js";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type AuthSession
} from "./services/security/rbac.js";
import { redactSecrets } from "./services/security/crypto.js";
import { registerAiAssistantRoutes } from "./routes/ai-assistant.js";
import { registerAiLandingZoneRoutes } from "./routes/ai-lz.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerBootstrapRoutes } from "./routes/bootstrap.js";
import { registerCatalogRoutes } from "./routes/catalog.js";
import { registerDashboardRoutes } from "./routes/dashboard.js";
import { registerEnvironmentRoutes } from "./routes/environments.js";
import { registerGitRoutes } from "./routes/git.js";
import { registerLandingZoneRoutes } from "./routes/landing-zones.js";
import { registerNamingRoutes } from "./routes/naming.js";
import { registerPipelineRoutes } from "./routes/pipelines.js";
import { registerSystemRoutes } from "./routes/system.js";
import { registerTerraformRoutes } from "./routes/terraform.js";
import { registerWorkflowRoutes } from "./routes/workflow.js";

export interface BuiltApp {
  app: FastifyInstance;
  dbCtx: DatabaseContext;
}

export async function buildApp(config: AppConfig): Promise<BuiltApp> {
  const dbCtx = await initializeDatabase(config);
  await seedBaselineData(dbCtx.db);
  await syncCatalogFromDisk(dbCtx.db);

  const app = Fastify({ logger: config.NODE_ENV !== "test" });

  await app.register(cors, {
    origin: config.WEB_ORIGIN,
    credentials: true
  });
  await app.register(cookie);

  app.addHook("onRequest", async (request) => {
    const token = request.cookies?.[SESSION_COOKIE_NAME];
    if (token) {
      const session = verifySessionToken(token, config.resolvedSessionSecret);
      if (session) {
        (request as typeof request & { authSession?: AuthSession }).authSession = session;
      }
    }
  });

  app.addHook("onSend", async (_request, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
  });

  app.setErrorHandler((err, _request, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    const message = redactSecrets((err as Error).message || "Internal server error");
    return reply.code(status).send({ error: message });
  });

  app.addHook("onClose", async () => {
    await dbCtx.close();
  });

  registerSystemRoutes(app, config);
  registerAuthRoutes(app, dbCtx.db, config);
  registerDashboardRoutes(app, dbCtx.db);
  registerEnvironmentRoutes(app, dbCtx.db);
  registerAuditRoutes(app, dbCtx.db);
  registerNamingRoutes(app);
  registerGitRoutes(app, dbCtx.db, config);
  registerCatalogRoutes(app, dbCtx.db);
  registerTerraformRoutes(app, dbCtx.db, config);
  registerLandingZoneRoutes(app, dbCtx.db, config);
  registerPipelineRoutes(app, dbCtx.db, config);
  registerAiLandingZoneRoutes(app, dbCtx.db, config);
  registerBootstrapRoutes(app, dbCtx.db, config);
  registerAiAssistantRoutes(app, dbCtx.db, config);
  registerWorkflowRoutes(app, dbCtx.db, config);

  return { app, dbCtx };
}

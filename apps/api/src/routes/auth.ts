import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import { users } from "../db/schema.js";
import { recordAuditLog } from "../services/security/audit.js";
import {
  SESSION_COOKIE_NAME,
  signSessionToken,
  type AuthSession
} from "../services/security/rbac.js";

const createSessionSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(2).max(80),
  role: z.enum(["admin", "platform_engineer", "developer", "reviewer", "viewer"])
});

export function registerAuthRoutes(app: FastifyInstance, db: AppDb, config: AppConfig): void {
  app.get("/api/auth/session", async (request) => {
    const session = (request as typeof request & { authSession?: AuthSession }).authSession;
    if (!session) {
      return { authenticated: false, user: null };
    }
    return {
      authenticated: true,
      user: {
        userId: session.userId,
        email: session.email,
        displayName: session.displayName,
        role: session.role
      }
    };
  });

  app.post("/api/auth/session", async (request, reply) => {
    if (config.NODE_ENV === "production") {
      return reply.code(403).send({
        error: "Direct session creation is disabled in production; use OAuth/Entra ID SSO."
      });
    }
    const parsed = createSessionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
    }

    const { email, displayName, role } = parsed.data;
    let user = await db.select().from(users).where(eq(users.email, email)).get();
    if (!user) {
      user = {
        id: crypto.randomUUID(),
        email,
        displayName,
        role,
        createdAt: new Date().toISOString()
      };
      await db.insert(users).values(user);
    } else {
      await db.update(users).set({ displayName, role }).where(eq(users.id, user.id));
      user = { ...user, displayName, role };
    }

    const session: AuthSession = {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      role,
      issuedAt: Date.now()
    };

    const token = signSessionToken(session, config.resolvedSessionSecret);
    reply.setCookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false
    });

    await recordAuditLog(db, {
      session,
      action: "auth.session.create",
      targetType: "user",
      targetId: user.id,
      outcome: "success",
      details: { role },
      request
    });

    return {
      authenticated: true,
      user: {
        userId: session.userId,
        email: session.email,
        displayName: session.displayName,
        role: session.role
      }
    };
  });

  app.delete("/api/auth/session", async (request, reply) => {
    const session = (request as typeof request & { authSession?: AuthSession }).authSession;
    reply.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
    if (session) {
      await recordAuditLog(db, {
        session,
        action: "auth.session.logout",
        targetType: "user",
        targetId: session.userId,
        outcome: "success",
        request
      });
    }
    return { ok: true };
  });
}

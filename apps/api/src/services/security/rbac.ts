import crypto from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { UserRole } from "@tfai/shared";

export interface AuthSession {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  issuedAt: number;
}

export const SESSION_COOKIE_NAME = "tfai_session";

const ROLE_WEIGHT: Record<UserRole, number> = {
  viewer: 1,
  reviewer: 2,
  developer: 3,
  platform_engineer: 4,
  admin: 5
};

export function hasRequiredRole(actual: UserRole, minimum: UserRole): boolean {
  return ROLE_WEIGHT[actual] >= ROLE_WEIGHT[minimum];
}

export function signSessionToken(session: AuthSession, secret: string): string {
  const payload = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): AuthSession | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AuthSession;
    if (!parsed.userId || !parsed.email || !parsed.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function requireRole(minimumRole: UserRole) {
  return async function roleGuard(request: FastifyRequest, reply: FastifyReply) {
    const session = (request as FastifyRequest & { authSession?: AuthSession }).authSession;
    if (!session) {
      return reply.code(401).send({ error: "Authentication required" });
    }
    if (!hasRequiredRole(session.role, minimumRole)) {
      return reply.code(403).send({
        error: `Forbidden: requires role '${minimumRole}' or higher (current '${session.role}')`
      });
    }
  };
}

export function assertProductionApprovalInvariant(envCode: string, requiresApproval: boolean): void {
  if (envCode.trim().toLowerCase() === "prd" && !requiresApproval) {
    throw new Error(
      "Policy violation: Production ('prd') approval controls cannot be disabled or bypassed."
    );
  }
}

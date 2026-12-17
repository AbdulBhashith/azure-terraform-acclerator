import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import {
  decryptSecret,
  encryptSecret,
  redactSecrets,
  scanForPotentialSecrets
} from "./services/security/crypto.js";

describe("Phase 1 Foundation: Security, RBAC, Environments & Audit", () => {
  let built: BuiltApp;

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      DB_DIALECT: "sqlite",
      SQLITE_PATH: ":memory:",
      TFAI_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
      TFAI_SESSION_SECRET: "test-session-secret-with-at-least-32-characters"
    });
    built = await buildApp(config);
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("encrypts and decrypts secrets with AES-256-GCM and rejects tampering", () => {
    const key = crypto.randomBytes(32);
    const envelope = encryptSecret("ghp_1234567890abcdefghijklmnop", key);
    expect(envelope).not.toContain("ghp_");
    expect(decryptSecret(envelope, key)).toBe("ghp_1234567890abcdefghijklmnop");

    const parsed = JSON.parse(envelope) as { ciphertext: string };
    parsed.ciphertext = Buffer.from("tampered").toString("base64");
    expect(() => decryptSecret(JSON.stringify(parsed), key)).toThrow();
  });

  it("redacts and detects leaked credentials before commits or logs", () => {
    const sample = 'token = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"';
    expect(redactSecrets(sample)).not.toContain("ghp_");
    const findings = scanForPotentialSecrets('client_secret = "super-secret-value-1234"');
    expect(findings.length).toBeGreaterThan(0);
  });

  it("seeds default dev/uat/prd environments and enforces RBAC + prd approval lock", async () => {
    const unauthCreate = await built.app.inject({
      method: "POST",
      url: "/api/environments",
      payload: { code: "sit", displayName: "System Integration", requiresApproval: false }
    });
    expect(unauthCreate.statusCode).toBe(401);

    const devLogin = await built.app.inject({
      method: "POST",
      url: "/api/auth/session",
      payload: { email: "dev@contoso.com", displayName: "Dev User", role: "developer" }
    });
    expect(devLogin.statusCode).toBe(200);
    const devCookie = devLogin.headers["set-cookie"] as string;

    const devCreateEnv = await built.app.inject({
      method: "POST",
      url: "/api/environments",
      headers: { cookie: devCookie },
      payload: { code: "sit", displayName: "System Integration", requiresApproval: false }
    });
    expect(devCreateEnv.statusCode).toBe(403);

    const adminLogin = await built.app.inject({
      method: "POST",
      url: "/api/auth/session",
      payload: { email: "admin@contoso.com", displayName: "Admin User", role: "admin" }
    });
    const adminCookie = adminLogin.headers["set-cookie"] as string;

    const bypassPrd = await built.app.inject({
      method: "PATCH",
      url: "/api/environments/prd",
      headers: { cookie: adminCookie },
      payload: { requiresApproval: false }
    });
    expect(bypassPrd.statusCode).toBe(403);

    const createSit = await built.app.inject({
      method: "POST",
      url: "/api/environments",
      headers: { cookie: adminCookie },
      payload: {
        code: "sit",
        displayName: "System Integration",
        requiresApproval: true,
        protectedBranchOnly: false
      }
    });
    expect(createSit.statusCode).toBe(201);

    const dash = await built.app.inject({ method: "GET", url: "/api/dashboard" });
    expect(dash.statusCode).toBe(200);
    const body = dash.json();
    expect(body.environments.map((e: { code: string }) => e.code)).toEqual([
      "dev",
      "uat",
      "prd",
      "sit"
    ]);
    expect(
      body.recentAuditLogs.some(
        (l: { action: string; outcome: string }) =>
          l.action === "environment.approval.bypass_attempt" && l.outcome === "denied"
      )
    ).toBe(true);
  });

  it("derives enterprise naming and state keys via /api/naming/derive", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/naming/derive",
      payload: {
        level: "level3",
        workloadKind: "ai-agent",
        application: "Terasmus",
        region: "asia",
        environment: "dev",
        resourceSlug: "aks",
        summary: "Add AKS infrastructure"
      }
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      repositoryName: "azure-level3-ai-agent-terasmus-asia",
      pipelineName: "PL-L3-AI-AGENT-TERASMUS-ASIA-DEPLOY",
      variableGroupName: "VG-L3-AI-AGENT-TERASMUS-ASIA-DEV",
      stateKey: "level3/ai-agent/terasmus/asia/dev/infrastructure.tfstate",
      branchName: "feature/terasmus-asia-dev-aks",
      pullRequestTitle: "[L3][AI-AGENT][TERASMUS][ASIA][DEV] Add AKS infrastructure"
    });
  });
});

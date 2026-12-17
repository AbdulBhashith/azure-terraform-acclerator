import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import { aiProviderConfigs } from "./db/schema.js";

describe("Phase 9 Enterprise Hardening, Production Guardrails & Full Catalog Sweep", () => {
  let built: BuiltApp;
  let devCookie: string;

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      DB_DIALECT: "sqlite",
      SQLITE_PATH: ":memory:",
      TFAI_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
      TFAI_SESSION_SECRET: "test-session-secret-with-at-least-32-characters"
    });
    built = await buildApp(config);

    const login = await built.app.inject({
      method: "POST",
      url: "/api/auth/session",
      payload: { email: "sec@contoso.com", displayName: "Security Tester", role: "admin" }
    });
    devCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("enforces production secret requirements and disables dev session bypass in production", async () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        TFAI_TOKEN_ENCRYPTION_KEY: "0000000000000000000000000000000000000000000000000000000000000000",
        TFAI_SESSION_SECRET: "short"
      })
    ).toThrow(/Production mode requires/);

    const prodConfig = loadConfig({
      NODE_ENV: "production",
      DB_DIALECT: "sqlite",
      SQLITE_PATH: ":memory:",
      TFAI_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
      TFAI_SESSION_SECRET: "prod-session-secret-with-minimum-32-characters-ok"
    });
    const prodBuilt = await buildApp(prodConfig);
    try {
      const res = await prodBuilt.app.inject({
        method: "POST",
        url: "/api/auth/session",
        payload: { email: "attacker@evil.com", displayName: "Bypass", role: "admin" }
      });
      expect(res.statusCode).toBe(403);
    } finally {
      await prodBuilt.app.close();
    }
  });

  it("emits defensive HTTP security headers on every response", async () => {
    const res = await built.app.inject({ method: "GET", url: "/api/system/health" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("generates valid, terraform-fmt-clean, secret-free HCL for every registered AVM catalog module", async () => {
    const listRes = await built.app.inject({ method: "GET", url: "/api/catalog/modules" });
    const modules = listRes.json().modules as Array<{ catalogKey: string }>;
    expect(modules.length).toBeGreaterThanOrEqual(15);
    expect(modules.some((m) => m.catalogKey === "virtual-machines")).toBe(true);

    for (const mod of modules) {
      const previewRes = await built.app.inject({
        method: "POST",
        url: "/api/terraform/preview",
        headers: { cookie: devCookie },
        payload: {
          catalogKey: mod.catalogKey,
          level: "level3",
          workloadKind: "ai-agent",
          application: "terasmus",
          region: "asia",
          azureLocation: "southeastasia",
          environment: "dev",
          costCenter: "CC-SEC-01",
          properties: {}
        }
      });
      expect(previewRes.statusCode).toBe(200);
      const body = previewRes.json();
      expect(Object.keys(body.mergeResult.mergedFiles).some((k) => k.endsWith(".tf"))).toBe(false);
      expect(body.validation.hclSyntaxValid).toBe(true);
      expect(body.validation.terraformFmtOk).toBe(true);
      expect(body.validation.secretScanPassed).toBe(true);
      expect(body.validation.valid).toBe(true);
    }
  }, 45000);

  it("handles optional AI API key encryption without exposing raw keys or blocking generation", async () => {
    const emptySuggest = await built.app.inject({
      method: "POST",
      url: "/api/ai-assistant/suggest",
      headers: { cookie: devCookie },
      payload: { catalogKey: "aks", prompt: "HA cluster", environment: "prd", region: "asia" }
    });
    expect(emptySuggest.statusCode).toBe(200);
    expect(emptySuggest.json().aiEnabled).toBe(false);

    const rawAiKey = "sk-test-secret-key-999999999";
    const saveRes = await built.app.inject({
      method: "POST",
      url: "/api/ai-assistant/config",
      headers: { cookie: devCookie },
      payload: { provider: "openai", model: "gpt-4o", apiKey: rawAiKey }
    });
    expect(saveRes.statusCode).toBe(201);
    expect(JSON.stringify(saveRes.json())).not.toContain(rawAiKey);

    const row = await built.dbCtx.db.select().from(aiProviderConfigs).get();
    expect(row?.encryptedApiKey).not.toContain(rawAiKey);

    const getRes = await built.app.inject({ method: "GET", url: "/api/ai-assistant/config" });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().configured).toBe(true);
    expect(JSON.stringify(getRes.json())).not.toContain(rawAiKey);

    const delRes = await built.app.inject({
      method: "DELETE",
      url: "/api/ai-assistant/config",
      headers: { cookie: devCookie }
    });
    expect(delRes.statusCode).toBe(200);
  });
});

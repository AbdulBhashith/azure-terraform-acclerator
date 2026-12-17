import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";

describe("Phase 3 AVM Module Catalog & Extensibility", () => {
  let built: BuiltApp;
  let adminCookie: string;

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
      payload: { email: "catalog@contoso.com", displayName: "Platform Eng", role: "platform_engineer" }
    });
    adminCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("loads pinned official AVM modules from declarative YAML catalog", async () => {
    const res = await built.app.inject({ method: "GET", url: "/api/catalog/modules" });
    expect(res.statusCode).toBe(200);
    const modules = res.json().modules as Array<{ catalogKey: string; pinnedVersion: string; avmSource: string }>;
    expect(modules.length).toBeGreaterThanOrEqual(13);

    const aks = modules.find((m) => m.catalogKey === "aks");
    expect(aks?.avmSource).toBe("Azure/avm-res-containerservice-managedcluster/azurerm");
    expect(aks?.pinnedVersion).toBe("0.11.0");
  });

  it("filters by category/search and allows dynamic module registration without code changes", async () => {
    const aiRes = await built.app.inject({
      method: "GET",
      url: "/api/catalog/modules?category=AI+%26+ML&search=Foundry"
    });
    expect(aiRes.statusCode).toBe(200);
    expect(aiRes.json().modules.some((m: { catalogKey: string }) => m.catalogKey === "cognitive-foundry")).toBe(
      true
    );

    const regRes = await built.app.inject({
      method: "POST",
      url: "/api/catalog/modules",
      headers: { cookie: adminCookie },
      payload: {
        catalogKey: "redis-cache",
        resourceName: "Azure Cache for Redis",
        category: "Databases",
        description: "Managed Redis via AVM for AI Gateway semantic caching.",
        avmSource: "Azure/avm-res-cache-redis/azurerm",
        pinnedVersion: "0.4.0",
        enterpriseWrapperPath: "azure-shared-avm-enterprise-modules//modules/redis?ref=v1.0.0",
        inputsSchema: [
          {
            name: "sku_name",
            label: "Redis SKU",
            type: "select",
            required: true,
            defaultValue: "Premium",
            options: ["Standard", "Premium"],
            description: "Redis SKU",
            group: "core"
          }
        ],
        enterpriseDefaults: { minimum_tls_version: "1.2" },
        securityControls: ["TLS 1.2 enforced"],
        outputs: [{ name: "redis_id", description: "Redis ID" }],
        dependencies: ["vnet"]
      }
    });
    expect(regRes.statusCode).toBe(201);

    const fetchNew = await built.app.inject({
      method: "GET",
      url: "/api/catalog/modules/redis-cache"
    });
    expect(fetchNew.statusCode).toBe(200);
    expect(fetchNew.json().module.pinnedVersion).toBe("0.4.0");
  });
});

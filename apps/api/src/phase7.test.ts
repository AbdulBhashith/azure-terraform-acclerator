import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";

describe("Phase 7 AI Landing Zone Integration (Scenarios 8, 9, 10)", () => {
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
      payload: { email: "ai@contoso.com", displayName: "AI Architect", role: "developer" }
    });
    devCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("Scenario 8: Generates Regional AI Gateway Terraform passing terraform fmt & policy checks", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/ai-lz/gateway/preview",
      headers: { cookie: devCookie },
      payload: {
        region: "asia",
        azureLocation: "southeastasia",
        environment: "prd",
        apimSku: "StandardV2_1",
        vnetMode: "Internal",
        tokensPerMinuteQuota: 150000,
        approvedModels: ["gpt-4o", "gpt-4o-mini"]
      }
    });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.derivedNames.repositoryName).toBe("azure-platform-ai-gateway-asia");
    expect(json.derivedNames.stateKey).toBe("platform/ai-gateway/asia/prd/infrastructure.tfstate");
    expect(json.validation.hclSyntaxValid).toBe(true);
    expect(json.validation.terraformFmtOk).toBe(true);
    expect(Object.keys(json.mergeResult.mergedFiles).some((k) => k.endsWith(".tf"))).toBe(false);
    expect(json.referencedModuleFiles["gateway_policies.tf"]).toContain(
      "azure-openai-token-limit"
    );
  }, 15000);

  it("Scenario 9: Generates AI Agent Landing Zone bound to regional gateway and blocks unapproved cross-region routing", async () => {
    // Reject mismatched primary regional gateway (Asia workload trying to bind Americas gateway)
    const badRes = await built.app.inject({
      method: "POST",
      url: "/api/ai-lz/agent/preview",
      headers: { cookie: devCookie },
      payload: {
        application: "terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        primaryGatewayRegion: "americas",
        requestedModels: ["gpt-4o"]
      }
    });
    expect(badRes.statusCode).toBe(400);

    // Reject unapproved automatic cross-region failover
    const unapprovedFailover = await built.app.inject({
      method: "POST",
      url: "/api/ai-lz/agent/preview",
      headers: { cookie: devCookie },
      payload: {
        application: "terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        primaryGatewayRegion: "asia",
        failoverGatewayRegion: "australia",
        approveCrossRegionFailover: false,
        requestedModels: ["gpt-4o"]
      }
    });
    expect(unapprovedFailover.statusCode).toBe(400);

    // Valid Agent Landing Zone with Container Apps & matching Asia AI Gateway
    const okRes = await built.app.inject({
      method: "POST",
      url: "/api/ai-lz/agent/preview",
      headers: { cookie: devCookie },
      payload: {
        application: "terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        deploymentMode: "ailz-integrated",
        computeRuntime: "container-apps",
        primaryGatewayRegion: "asia",
        failoverGatewayRegion: "australia",
        approveCrossRegionFailover: true,
        crossRegionResidencyApproved: true,
        requestedModels: ["gpt-4o"]
      }
    });
    expect(okRes.statusCode).toBe(200);
    const json = okRes.json();
    expect(json.derivedNames.repositoryName).toBe("azure-level3-ai-agent-terasmus-asia");
    expect(json.validation.terraformFmtOk).toBe(true);
    expect(Object.keys(json.mergeResult.mergedFiles).some((k) => k.endsWith(".tf"))).toBe(false);
    expect(json.referencedModuleFiles["agent_landing_zone.tf"]).toContain(
      "azure-platform-ai-gateway-asia"
    );
    expect(json.referencedModuleFiles["agent_landing_zone.tf"]).toContain(
      'module "agent_container_app"'
    );
  }, 15000);

  it("Scenario 10: Generates Traditional AI Workload without forcing Agent Landing Zone architecture", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/ai-lz/traditional/preview",
      headers: { cookie: devCookie },
      payload: {
        application: "forecasting",
        workloadKind: "ai-ml",
        pattern: "composable_avm",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        includeAzureMl: true,
        includeFoundry: true,
        includeAiSearch: false,
        primaryGatewayRegion: "asia",
        requestedModels: ["gpt-4o"]
      }
    });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.derivedNames.repositoryName).toBe("azure-level3-ai-ml-forecasting-asia");
    expect(json.derivedNames.stateKey).toBe("level3/ai-ml/forecasting/asia/dev/infrastructure.tfstate");
    expect(json.validation.terraformFmtOk).toBe(true);
    expect(Object.keys(json.mergeResult.mergedFiles).some((k) => k.endsWith(".tf"))).toBe(false);
    expect(json.referencedModuleFiles["traditional_ai_workload.tf"]).toContain('module "azure_ml"');
    expect(json.referencedModuleFiles["traditional_ai_workload.tf"]).not.toContain(
      'module "agent_container_app"'
    );
  }, 15000);
});

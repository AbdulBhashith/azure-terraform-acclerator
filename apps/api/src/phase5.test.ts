import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import { buildBlueprintFiles } from "./services/landing-zone/hierarchy-service.js";
import { validateTerraformWorkspace } from "./services/terraform/validator.js";

describe("Phase 5 Enterprise Landing Zone Hierarchy (L0–L3 & AI Governance)", () => {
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
      payload: { email: "arch@contoso.com", displayName: "LZ Architect", role: "admin" }
    });
    adminCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("exposes L0, L1, L2, Shared, and Regional AI Gateway hierarchy blueprints", async () => {
    const res = await built.app.inject({ method: "GET", url: "/api/landing-zones/hierarchy" });
    expect(res.statusCode).toBe(200);
    const repoNames = res.json().blueprints.map((b: { repoName: string }) => b.repoName);
    expect(repoNames).toContain("azure-shared-avm-enterprise-modules");
    expect(repoNames).toContain("azure-shared-pipeline-templates");
    expect(repoNames).toContain("azure-level0-bootstrap");
    expect(repoNames).toContain("azure-level1-governance");
    expect(repoNames).toContain("azure-level2-americas");
    expect(repoNames).toContain("azure-level2-asia");
    expect(repoNames).toContain("azure-level2-australia");
    expect(repoNames).toContain("azure-platform-ai-gateway-asia");
  });

  it("validates L0, L1 AI Governance policies, and L2 Regional Hub templates with terraform fmt", async () => {
    for (const bp of ["level0", "level1", "level2-asia"] as const) {
      const files = buildBlueprintFiles({
        blueprintKey: bp,
        region: bp === "level2-asia" ? "asia" : "global"
      });
      const val = await validateTerraformWorkspace({
        files,
        region: "asia",
        azureLocation: "southeastasia",
        environment: "prd",
        terraformBin: "terraform"
      });
      expect(val.hclSyntaxValid).toBe(true);
      expect(val.terraformFmtOk).toBe(true);
      expect(val.secretScanPassed).toBe(true);

      if (bp === "level1") {
        expect(files["terraform/main.tf"]).toContain("pol-ai-service-security-baseline");
        expect(files["terraform/main.tf"]).toContain("pol-ai-approved-regions");
        expect(files["terraform/main.tf"]).toContain("pol-ai-approved-models");
      }
    }
  });

  it("registers Level 3 workload environments with derived naming and state keys", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/landing-zones/workloads",
      headers: { cookie: adminCookie },
      payload: {
        gitConnectionId: "conn-1",
        application: "Forecasting",
        workloadKind: "ai-ml",
        region: "asia",
        environment: "dev",
        architecturePattern: "aiml_ptn"
      }
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.derived.repositoryName).toBe("azure-level3-ai-ml-forecasting-asia");
    expect(body.derived.pipelineName).toBe("PL-L3-AI-ML-FORECASTING-ASIA-DEPLOY");
    expect(body.derived.variableGroupName).toBe("VG-L3-AI-ML-FORECASTING-ASIA-DEV");
    expect(body.derived.stateKey).toBe("level3/ai-ml/forecasting/asia/dev/infrastructure.tfstate");
  });
});

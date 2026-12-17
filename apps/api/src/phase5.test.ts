import crypto from "node:crypto";
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import {
  buildBlueprintFiles,
  buildSharedLevelStackFiles
} from "./services/landing-zone/hierarchy-service.js";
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

  it("validates .tfvars-only L0/L1/L2 repos paired with shared AVM stacks, YAML Level 1 policies/RBAC, and full AVM consent sync", async () => {
    const stackMap = {
      level0: "level0",
      level1: "level1",
      "level2-asia": "level2"
    } as const;

    for (const bp of ["level0", "level1", "level2-asia"] as const) {
      const files = buildBlueprintFiles({
        blueprintKey: bp,
        region: bp === "level2-asia" ? "asia" : "global"
      });
      // L0, L1, L2 repos must NOT contain any .tf files
      expect(Object.keys(files).some((k) => k.endsWith(".tf"))).toBe(false);

      const val = await validateTerraformWorkspace({
        files,
        referencedModuleFiles: buildSharedLevelStackFiles(stackMap[bp]),
        region: "asia",
        azureLocation: "southeastasia",
        environment: "prd",
        terraformBin: "terraform"
      });
      expect(val.hclSyntaxValid).toBe(true);
      expect(val.terraformFmtOk).toBe(true);
      expect(val.secretScanPassed).toBe(true);

      if (bp === "level1") {
        expect(files["policies/ai_governance_policies.yaml"]).toContain(
          "pol-ai-service-security-baseline"
        );
        expect(files["policies/ai_governance_policies.yaml"]).toContain("pol-ai-approved-regions");
        expect(files["policies/ai_governance_policies.yaml"]).toContain("pol-ai-approved-models");
        expect(files["rbac/role_assignments.yaml"]).toContain("role_assignments:");
      }
    }

    const sharedAvmFiles = buildBlueprintFiles({
      blueprintKey: "shared-avm",
      region: "global",
      consentMirrorAllAvm: true
    });
    const keys = Object.keys(sharedAvmFiles);
    expect(keys.some((k) => k.endsWith("/main.tf"))).toBe(false);
    expect(keys.some((k) => k.startsWith("resources/"))).toBe(true);
    expect(keys.some((k) => k.startsWith("patterns/"))).toBe(true);
    expect(keys.some((k) => k.startsWith("utilities/"))).toBe(true);
    expect(sharedAvmFiles["stacks/level1/level1_governance.tf"]).toContain("yamldecode(");

    // Requires explicit user consent on POST /api/avm/sync
    const deniedSync = await built.app.inject({
      method: "POST",
      url: "/api/avm/sync",
      headers: { cookie: adminCookie },
      payload: { consentAccepted: false }
    });
    expect(deniedSync.statusCode).toBe(400);

    const consentSync = await built.app.inject({
      method: "POST",
      url: "/api/avm/sync",
      headers: { cookie: adminCookie },
      payload: { consentAccepted: true, refreshFromUpstream: false }
    });
    expect(consentSync.statusCode).toBe(200);
    expect(consentSync.json().resourcesCount).toBeGreaterThanOrEqual(100);
    expect(consentSync.json().patternsCount).toBeGreaterThanOrEqual(30);
    expect(consentSync.json().utilitiesCount).toBeGreaterThanOrEqual(5);

    const gwFiles = buildBlueprintFiles({ blueprintKey: "ai-gateway-asia", region: "asia" });
    expect(Object.keys(gwFiles).some((k) => k.endsWith(".tf"))).toBe(false);
    expect(gwFiles["environments/prd/ai_gateway.tfvars"]).toContain('region                  = "asia"');
  }, 20000);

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

  it("batch-initializes enterprise repositories (including shared & AI gateway blueprints) with real commits", async () => {
    const createdRepos: string[] = [];
    const commitsByRepo: Record<string, number> = {};

    const srv = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const p = decodeURIComponent(url.pathname);
      res.setHeader("Content-Type", "application/json");

      if (p === "/gh/user") {
        res.end(JSON.stringify({ id: 1, login: "ent-owner", html_url: "https://github.com/ent-owner" }));
        return;
      }
      if (p === "/gh/user/orgs") {
        res.end(JSON.stringify([{ id: 2, login: "ent-org", url: "https://api.github.com/orgs/ent-org" }]));
        return;
      }
      if (p === "/gh/orgs/ent-org/repos" && req.method === "GET") {
        res.end(JSON.stringify([]));
        return;
      }
      if (p === "/gh/orgs/ent-org/repos" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { name: string };
        createdRepos.push(parsed.name);
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            id: 100 + createdRepos.length,
            name: parsed.name,
            full_name: `ent-org/${parsed.name}`,
            default_branch: "main",
            html_url: `https://github.com/ent-org/${parsed.name}`,
            private: true
          })
        );
        return;
      }
      const repoMatch = p.match(/^\/gh\/repos\/ent-org\/([^/]+)(\/.*)$/);
      if (repoMatch) {
        const repoName = repoMatch[1];
        const sub = repoMatch[2];
        if (sub === "/git/ref/heads/main") {
          res.end(JSON.stringify({ object: { sha: "sha-main" } }));
          return;
        }
        if (sub === "/git/commits/sha-main") {
          res.end(JSON.stringify({ sha: "sha-main", tree: { sha: "tree-empty" } }));
          return;
        }
        if (sub === "/git/trees/tree-empty") {
          res.end(JSON.stringify({ tree: [] }));
          return;
        }
        if (sub === "/git/blobs" && req.method === "POST") {
          res.statusCode = 201;
          res.end(JSON.stringify({ sha: `blob-${crypto.randomBytes(3).toString("hex")}` }));
          return;
        }
        if (sub === "/git/trees" && req.method === "POST") {
          res.statusCode = 201;
          res.end(JSON.stringify({ sha: "tree-new" }));
          return;
        }
        if (sub === "/git/commits" && req.method === "POST") {
          commitsByRepo[repoName] = (commitsByRepo[repoName] ?? 0) + 1;
          res.statusCode = 201;
          res.end(JSON.stringify({ sha: "commit-abc1234", html_url: "https://github.com/c" }));
          return;
        }
        if (sub === "/git/refs/heads/main" && req.method === "PATCH") {
          res.end(JSON.stringify({ ref: "refs/heads/main", object: { sha: "commit-abc1234" } }));
          return;
        }
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: `Unhandled mock ${req.method} ${p}` }));
    });

    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    try {
      const addr = srv.address() as { port: number };
      const connRes = await built.app.inject({
        method: "POST",
        url: "/api/git/connections",
        headers: { cookie: adminCookie },
        payload: {
          provider: "github",
          authMethod: "pat_encrypted",
          organization: "ent-org",
          baseUrl: `http://127.0.0.1:${addr.port}/gh`,
          token: "ghp_batchProvisionToken1234"
        }
      });
      expect(connRes.statusCode).toBe(201);
      const connId = connRes.json().connection.id as string;

      const batchRes = await built.app.inject({
        method: "POST",
        url: "/api/landing-zones/repositories/provision-batch",
        headers: { cookie: adminCookie },
        payload: {
          gitConnectionId: connId,
          blueprintKeys: ["shared-avm", "shared-pipelines", "ai-gateway-asia"],
          createPullRequest: false
        }
      });
      expect(batchRes.statusCode).toBe(201);
      const batch = batchRes.json();
      expect(batch.succeededCount).toBe(3);
      expect(batch.failedCount).toBe(0);
      expect(createdRepos).toEqual([
        "azure-shared-avm-enterprise-modules",
        "azure-shared-pipeline-templates",
        "azure-platform-ai-gateway-asia"
      ]);
      expect(commitsByRepo["azure-platform-ai-gateway-asia"]).toBe(1);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 20000);
});

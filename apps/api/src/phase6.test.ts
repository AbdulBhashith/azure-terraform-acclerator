import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import yaml from "js-yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import { resolveRepoRoot } from "./services/catalog/catalog-service.js";

describe("Phase 6 Azure DevOps Pipelines & Full End-to-End MVP Workflow", () => {
  let built: BuiltApp;
  let mockServer: http.Server;
  let baseUrl: string;
  let adminCookie: string;

  // Stateful in-memory Git + ADO Pipelines server to test the FULL E2E MVP sequence
  const repoFiles = new Map<string, Map<string, Record<string, string>>>();
  const repoBranches = new Map<string, Set<string>>();
  const triggeredRuns: Array<{ pipelineId: string; env: string; refName: string }> = [];

  beforeAll(async () => {
    repoFiles.set("azure-level3-ai-agent-terasmus-asia", new Map([["main", new Map()]]));

    const filesByRepoBranch: Record<string, Record<string, Record<string, string>>> = {};
    const branchesByRepo: Record<string, string[]> = {};
    const prs: Array<{ id: number; title: string; source: string; target: string; status: string }> = [];

    mockServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathName = decodeURIComponent(url.pathname);
      res.setHeader("Content-Type", "application/json");

      if (pathName === "/myorg/_apis/connectionData") {
        res.end(JSON.stringify({ authenticatedUser: { id: "u1", providerDisplayName: "Platform Admin" } }));
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/git/repositories" && req.method === "GET") {
        const list = Object.keys(filesByRepoBranch).map((name) => ({
          id: name,
          name,
          defaultBranch: "refs/heads/main",
          webUrl: `https://dev.azure.com/myorg/Cloud/_git/${name}`
        }));
        res.end(JSON.stringify({ value: list }));
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/git/repositories" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { name: string };
        filesByRepoBranch[parsed.name] = { main: {} };
        branchesByRepo[parsed.name] = ["main"];
        res.statusCode = 201;
        res.end(JSON.stringify({ id: parsed.name, name: parsed.name, defaultBranch: "refs/heads/main" }));
        return;
      }

      const repoMatch = pathName.match(/^\/myorg\/Cloud\/_apis\/git\/repositories\/([^/]+)(\/.*)?$/);
      if (repoMatch) {
        const repo = repoMatch[1];
        const sub = repoMatch[2] || "";
        if (sub === "") {
          res.end(JSON.stringify({ id: repo, name: repo, defaultBranch: "refs/heads/main" }));
          return;
        }
        if (sub === "/refs" && req.method === "GET") {
          const list = (branchesByRepo[repo] || ["main"]).map((b) => ({
            name: `refs/heads/${b}`,
            objectId: `sha-${b}`
          }));
          res.end(JSON.stringify({ value: list }));
          return;
        }
        if (sub === "/refs" && req.method === "POST") {
          const parsed = JSON.parse(bodyStr) as Array<{ name: string }>;
          const newB = parsed[0].name.replace(/^refs\/heads\//, "");
          branchesByRepo[repo] = branchesByRepo[repo] || ["main"];
          if (!branchesByRepo[repo].includes(newB)) {
            branchesByRepo[repo].push(newB);
            filesByRepoBranch[repo][newB] = { ...(filesByRepoBranch[repo]["main"] || {}) };
          }
          res.statusCode = 201;
          res.end(JSON.stringify({ value: parsed }));
          return;
        }
        if (sub === "/items" && req.method === "GET") {
          const branch = url.searchParams.get("versionDescriptor.version") || "main";
          const filePath = url.searchParams.get("path");
          const map = filesByRepoBranch[repo]?.[branch] || {};
          if (filePath) {
            const clean = filePath.replace(/^\/+/, "");
            if (map[clean] === undefined) {
              res.statusCode = 404;
              res.end(JSON.stringify({ message: "Not found" }));
              return;
            }
            res.end(JSON.stringify({ content: map[clean] }));
            return;
          }
          const entries = Object.keys(map).map((p) => ({
            path: `/${p}`,
            isFolder: false,
            objectId: "blob"
          }));
          res.end(JSON.stringify({ value: entries }));
          return;
        }
        if (sub === "/pushes" && req.method === "POST") {
          const parsed = JSON.parse(bodyStr) as {
            refUpdates: Array<{ name: string }>;
            commits: Array<{
              changes: Array<{
                changeType: string;
                item: { path: string };
                newContent?: { content: string };
              }>;
            }>;
          };
          const branch = parsed.refUpdates[0].name.replace(/^refs\/heads\//, "");
          filesByRepoBranch[repo] = filesByRepoBranch[repo] || {};
          filesByRepoBranch[repo][branch] = filesByRepoBranch[repo][branch] || {};
          for (const ch of parsed.commits[0].changes) {
            const clean = ch.item.path.replace(/^\/+/, "");
            if (ch.changeType === "delete") {
              delete filesByRepoBranch[repo][branch][clean];
            } else if (ch.newContent) {
              filesByRepoBranch[repo][branch][clean] = ch.newContent.content;
            }
          }
          res.statusCode = 201;
          res.end(JSON.stringify({ commits: [{ commitId: `commit-${Date.now()}` }] }));
          return;
        }
        if (sub === "/pullrequests" && req.method === "POST") {
          const parsed = JSON.parse(bodyStr) as {
            title: string;
            sourceRefName: string;
            targetRefName: string;
          };
          const prId = prs.length + 101;
          prs.push({
            id: prId,
            title: parsed.title,
            source: parsed.sourceRefName,
            target: parsed.targetRefName,
            status: "active"
          });
          res.statusCode = 201;
          res.end(
            JSON.stringify({
              pullRequestId: prId,
              title: parsed.title,
              sourceRefName: parsed.sourceRefName,
              targetRefName: parsed.targetRefName,
              status: "active"
            })
          );
          return;
        }
      }

      // ADO Pipelines API
      if (pathName === "/myorg/Cloud/_apis/pipelines" && req.method === "GET") {
        res.end(JSON.stringify({ value: [] }));
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/pipelines" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { name: string };
        res.statusCode = 201;
        res.end(JSON.stringify({ id: 701, name: parsed.name }));
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/pipelines/701/runs" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as {
          resources: { repositories: { self: { refName: string } } };
          templateParameters: { env: string };
        };
        triggeredRuns.push({
          pipelineId: "701",
          env: parsed.templateParameters.env,
          refName: parsed.resources.repositories.self.refName
        });
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            id: 8801,
            name: "20261217.1",
            state: "inProgress",
            _links: { web: { href: "https://dev.azure.com/myorg/Cloud/_build/results?buildId=8801" } }
          })
        );
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/pipelines/701/runs/8801") {
        res.end(JSON.stringify({ id: 8801, name: "20261217.1", state: "completed", result: "succeeded" }));
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/build/builds/8801/timeline") {
        res.end(
          JSON.stringify({
            records: [
              { id: "s1", name: "Stage 8: Terraform Plan", type: "Task", state: "completed", result: "succeeded", log: { id: 12 } }
            ]
          })
        );
        return;
      }
      if (pathName === "/myorg/Cloud/_apis/build/builds/8801/logs/12") {
        res.setHeader("Content-Type", "text/plain");
        res.end("Plan: 4 to add, 0 to change, 0 to destroy.");
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ message: `Unhandled ${req.method} ${pathName}` }));
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, "127.0.0.1", () => {
        const addr = mockServer.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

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
      payload: { email: "mvp@contoso.com", displayName: "MVP Admin", role: "admin" }
    });
    adminCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    repoFiles.clear();
    repoBranches.clear();
  });

  it("validates shared 13-stage Azure DevOps template YAML syntax and stage structure", () => {
    const root = resolveRepoRoot();
    const tplPath = path.join(root, "templates", "shared-pipeline-templates", "templates", "terraform-deploy.yml");
    const raw = fs.readFileSync(tplPath, "utf8").replace(/\$\{\{[^}]+\}\}/g, "ado_expr");
    const parsed = yaml.load(raw) as {
      parameters: Array<{ name: string }>;
      stages: Array<{ stage: string }>;
    };
    expect(parsed.parameters.map((p) => p.name)).toContain("env");
    expect(parsed.stages.map((s) => s.stage)).toEqual([
      "ValidateAndScan",
      "PlanInfrastructure",
      "ApplyInfrastructure"
    ]);
  });

  it("MVP E2E: Connect Git -> Init repos -> Generate AKS -> Incremental Key Vault -> Env folder -> Branch+PR -> Trigger PRD pipeline", async () => {
    // 1. Connect Azure DevOps
    const connRes = await built.app.inject({
      method: "POST",
      url: "/api/git/connections",
      headers: { cookie: adminCookie },
      payload: {
        provider: "azure_devops",
        authMethod: "ado_oauth",
        organization: "myorg",
        project: "Cloud",
        baseUrl,
        token: "ado-mvp-token"
      }
    });
    expect(connRes.statusCode).toBe(201);
    const connId = connRes.json().connection.id as string;

    // 2. Initialize enterprise shared pipeline template repository & workload repo
    const initSharedRes = await built.app.inject({
      method: "POST",
      url: "/api/landing-zones/repositories/provision",
      headers: { cookie: adminCookie },
      payload: { gitConnectionId: connId, blueprintKey: "shared-pipelines", createPullRequest: false }
    });
    expect(initSharedRes.statusCode).toBe(201);

    const createAppRepo = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "myorg",
        project: "Cloud",
        name: "azure-level3-ai-agent-terasmus-asia",
        hierarchyLevel: "level3",
        workloadKind: "ai-agent",
        region: "asia",
        application: "terasmus"
      }
    });
    expect(createAppRepo.statusCode).toBe(201);

    // 3. Select AKS and generate AVM Terraform (creates ONLY environments/dev/terraform.tfvars + azure-pipelines.yml)
    const aksPreview = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: adminCookie },
      payload: {
        catalogKey: "aks",
        level: "level3",
        workloadKind: "ai-agent",
        application: "terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-AI-01",
        gitConnectionId: connId,
        repositoryName: "azure-level3-ai-agent-terasmus-asia",
        baseBranch: "main",
        properties: { kubernetes_version: "1.30" }
      }
    });
    expect(aksPreview.statusCode).toBe(200);
    const aksJson = aksPreview.json();
    expect(aksJson.validation.valid).toBe(true);
    expect(Object.keys(aksJson.mergeResult.mergedFiles)).toContain("pipelines/azure-pipelines.yml");
    expect(Object.keys(aksJson.mergeResult.mergedFiles)).toContain("environments/dev/aks.tfvars");
    expect(Object.keys(aksJson.mergeResult.mergedFiles).some((k) => k.endsWith(".tf"))).toBe(false);
    expect(Object.keys(aksJson.mergeResult.mergedFiles)).not.toContain("environments/prd/aks.tfvars");

    // 4. Commit AKS on feature branch & open PR
    const commitAks = await built.app.inject({
      method: "POST",
      url: `/api/terraform/changesets/${aksJson.changesetId}/commit`,
      headers: { cookie: adminCookie },
      payload: {
        gitConnectionId: connId,
        organization: "myorg",
        project: "Cloud",
        repositoryName: "azure-level3-ai-agent-terasmus-asia",
        baseBranch: "main",
        strategy: "pr",
        prTitle: aksJson.pullRequestTitle
      }
    });
    expect(commitAks.statusCode).toBe(201);
    expect(commitAks.json().pullRequest.prNumber).toBe(101);

    // 5. Incrementally add Key Vault from the feature branch without overwriting AKS!
    const kvPreview = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: adminCookie },
      payload: {
        catalogKey: "key-vault",
        level: "level3",
        workloadKind: "ai-agent",
        application: "terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-AI-01",
        gitConnectionId: connId,
        repositoryName: "azure-level3-ai-agent-terasmus-asia",
        baseBranch: "feature/terasmus-asia-dev-aks",
        properties: { sku_name: "standard" }
      }
    });
    expect(kvPreview.statusCode).toBe(200);
    const kvJson = kvPreview.json();
    expect(kvJson.mergeResult.status).toBe("merged");
    expect(kvJson.mergeResult.mergedFiles["environments/dev/aks.tfvars"]).toContain("aks_kubernetes_version");
    expect(kvJson.mergeResult.mergedFiles["environments/dev/key_vault.tfvars"]).toContain("key_vault_sku_name");

    // 6. Scenario 7: Enforce PRD approval lock & trigger deployment pipeline for env: prd
    const bypassAttempt = await built.app.inject({
      method: "POST",
      url: "/api/pipelines/trigger",
      headers: { cookie: adminCookie },
      payload: {
        gitConnectionId: connId,
        repositoryId: "azure-level3-ai-agent-terasmus-asia",
        repositoryName: "azure-level3-ai-agent-terasmus-asia",
        level: "level3",
        workloadKind: "ai-agent",
        application: "terasmus",
        region: "asia",
        environment: "prd",
        branch: "main",
        bypassApproval: true
      }
    });
    expect(bypassAttempt.statusCode).toBe(403);

    const triggerPrd = await built.app.inject({
      method: "POST",
      url: "/api/pipelines/trigger",
      headers: { cookie: adminCookie },
      payload: {
        gitConnectionId: connId,
        repositoryId: "azure-level3-ai-agent-terasmus-asia",
        repositoryName: "azure-level3-ai-agent-terasmus-asia",
        level: "level3",
        workloadKind: "ai-agent",
        application: "terasmus",
        region: "asia",
        environment: "prd",
        branch: "main"
      }
    });
    expect(triggerPrd.statusCode).toBe(201);
    const trigJson = triggerPrd.json();
    expect(trigJson.pipelineName).toBe("PL-L3-AI-AGENT-TERASMUS-ASIA-DEPLOY");
    expect(trigJson.variableGroupName).toBe("VG-L3-AI-AGENT-TERASMUS-ASIA-PRD");
    expect(trigJson.stateKey).toBe("level3/ai-agent/terasmus/asia/prd/infrastructure.tfstate");
    expect(trigJson.requiresApproval).toBe(true);
    expect(triggeredRuns[0]).toEqual({
      pipelineId: "701",
      env: "prd",
      refName: "refs/heads/main"
    });

    // Fetch live stage timeline & logs
    const logsRes = await built.app.inject({
      method: "GET",
      url: `/api/pipelines/deployments/${trigJson.deploymentId}/logs?gitConnectionId=${connId}`
    });
    expect(logsRes.statusCode).toBe(200);
    expect(logsRes.json().logs[0].text).toContain("Plan: 4 to add");
  }, 20000);
});

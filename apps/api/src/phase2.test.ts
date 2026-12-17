import crypto from "node:crypto";
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import { gitConnections } from "./db/schema.js";

describe("Phase 2 Git Integration: GitHub & Azure DevOps Adapters", () => {
  let built: BuiltApp;
  let mockServer: http.Server;
  let baseUrl: string;
  let adminCookie: string;

  const ghCapturedCommits: Array<{ message: string; entries: Array<{ path: string; sha: string | null }> }> = [];
  const adoCapturedPushes: Array<{ comment: string; changes: Array<{ changeType: string; item: { path: string } }> }> = [];
  let ghPrStatus: "open" | "closed" = "open";
  let ghPrMerged = false;

  beforeAll(async () => {
    mockServer = http.createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathName = decodeURIComponent(url.pathname);

      res.setHeader("Content-Type", "application/json");

      // --- GitHub REST API endpoints ---
      if (pathName === "/gh/user") {
        res.setHeader("x-oauth-scopes", "repo, read:org");
        res.end(JSON.stringify({ id: 1, login: "octo-admin", html_url: "https://github.com/octo-admin" }));
        return;
      }
      if (pathName === "/gh/user/orgs") {
        res.end(JSON.stringify([{ id: 10, login: "enterprise-azure", url: "https://api.github.com/orgs/enterprise-azure" }]));
        return;
      }
      if (pathName === "/gh/orgs/enterprise-azure/repos" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { name: string };
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            id: 500,
            name: parsed.name,
            full_name: `enterprise-azure/${parsed.name}`,
            default_branch: "main",
            html_url: `https://github.com/enterprise-azure/${parsed.name}`,
            private: true
          })
        );
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/ref/heads/main") {
        res.end(JSON.stringify({ object: { sha: "sha-main-111" } }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/refs" && req.method === "POST") {
        res.statusCode = 201;
        res.end(JSON.stringify({ ref: "refs/heads/feature/terasmus-asia-dev-aks", object: { sha: "sha-main-111" } }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/ref/heads/feature/terasmus-asia-dev-aks") {
        res.end(JSON.stringify({ object: { sha: "sha-feat-111" } }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/commits/sha-feat-111") {
        res.end(JSON.stringify({ sha: "sha-feat-111", tree: { sha: "tree-feat-111" } }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/blobs" && req.method === "POST") {
        res.statusCode = 201;
        res.end(JSON.stringify({ sha: `blob-${crypto.randomBytes(4).toString("hex")}` }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/trees" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { tree: Array<{ path: string; sha: string | null }> };
        ghCapturedCommits.push({ message: "pending", entries: parsed.tree });
        res.statusCode = 201;
        res.end(JSON.stringify({ sha: "tree-new-222" }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/commits" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { message: string };
        if (ghCapturedCommits.length > 0) ghCapturedCommits[ghCapturedCommits.length - 1].message = parsed.message;
        res.statusCode = 201;
        res.end(JSON.stringify({ sha: "commit-new-333", html_url: "https://github.com/commit/333" }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/git/refs/heads/feature/terasmus-asia-dev-aks" && req.method === "PATCH") {
        res.end(JSON.stringify({ ref: "refs/heads/feature/terasmus-asia-dev-aks", object: { sha: "commit-new-333" } }));
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/pulls" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as { title: string; head: string; base: string };
        res.statusCode = 201;
        res.end(
          JSON.stringify({
            id: 9001,
            number: 42,
            title: parsed.title,
            head: { ref: parsed.head },
            base: { ref: parsed.base },
            html_url: "https://github.com/enterprise-azure/azure-level3-ai-agent-terasmus-asia/pull/42",
            state: "open",
            merged: false
          })
        );
        return;
      }
      if (pathName === "/gh/repos/enterprise-azure/azure-level3-ai-agent-terasmus-asia/pulls/42") {
        res.end(
          JSON.stringify({
            id: 9001,
            number: 42,
            title: "[L3][AI-AGENT][TERASMUS][ASIA][DEV] Add AKS infrastructure",
            head: { ref: "feature/terasmus-asia-dev-aks" },
            base: { ref: "main" },
            html_url: "https://github.com/enterprise-azure/azure-level3-ai-agent-terasmus-asia/pull/42",
            state: ghPrStatus,
            merged: ghPrMerged
          })
        );
        return;
      }

      // --- Azure DevOps REST API v7.1 endpoints ---
      if (pathName === "/ado/myorg/_apis/connectionData") {
        res.end(JSON.stringify({ authenticatedUser: { id: "u1", providerDisplayName: "ADO Admin" } }));
        return;
      }
      if (pathName === "/ado/myorg/_apis/projects") {
        res.end(JSON.stringify({ value: [{ id: "p1", name: "CloudPlatform", state: "wellFormed" }] }));
        return;
      }
      if (pathName === "/ado/myorg/CloudPlatform/_apis/git/repositories/azure-level2-asia") {
        res.end(JSON.stringify({ id: "repo-l2", name: "azure-level2-asia", defaultBranch: "refs/heads/main" }));
        return;
      }
      if (pathName === "/ado/myorg/CloudPlatform/_apis/git/repositories/azure-level2-asia/refs") {
        res.end(
          JSON.stringify({
            value: [
              { name: "refs/heads/main", objectId: "ado-sha-1" },
              { name: "refs/heads/develop", objectId: "ado-sha-dev" }
            ]
          })
        );
        return;
      }
      if (pathName === "/ado/myorg/CloudPlatform/_apis/git/repositories/azure-level2-asia/items") {
        res.end(JSON.stringify({ value: [{ path: "/" }, { path: "/README.md", isFolder: false, objectId: "b1" }] }));
        return;
      }
      if (pathName === "/ado/myorg/CloudPlatform/_apis/git/repositories/azure-level2-asia/pushes" && req.method === "POST") {
        const parsed = JSON.parse(bodyStr) as {
          commits: Array<{ comment: string; changes: Array<{ changeType: string; item: { path: string } }> }>;
        };
        adoCapturedPushes.push(parsed.commits[0]);
        res.statusCode = 201;
        res.end(JSON.stringify({ commits: [{ commitId: "ado-commit-99" }] }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ message: `Mock unhandled route: ${req.method} ${pathName}` }));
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
      payload: { email: "platform@contoso.com", displayName: "Platform Eng", role: "admin" }
    });
    adminCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  it("connects GitHub, encrypts token at rest, creates repo/branch/commit/PR, and syncs status", async () => {
    const rawToken = "ghp_secretTokenValueMustBeEncrypted1234";
    const connectRes = await built.app.inject({
      method: "POST",
      url: "/api/git/connections",
      headers: { cookie: adminCookie },
      payload: {
        provider: "github",
        authMethod: "github_app",
        organization: "enterprise-azure",
        baseUrl: `${baseUrl}/gh`,
        token: rawToken
      }
    });
    expect(connectRes.statusCode).toBe(201);
    const connJson = connectRes.json();
    expect(JSON.stringify(connJson)).not.toContain(rawToken);
    const connId = connJson.connection.id as string;

    // Verify encrypted at rest in DB
    const dbRow = await built.dbCtx.db
      .select()
      .from(gitConnections)
      .where(eq(gitConnections.id, connId))
      .get();
    expect(dbRow?.encryptedTokenPayload).not.toContain(rawToken);

    // Enterprise naming check rejects invalid name
    const badRepo = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        name: "bad-repo-name",
        enforceEnterpriseNaming: true
      }
    });
    expect(badRepo.statusCode).toBe(400);

    // Create compliant Level 3 repo
    const goodRepo = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        name: "azure-level3-ai-agent-terasmus-asia",
        hierarchyLevel: "level3",
        workloadKind: "ai-agent",
        region: "asia",
        application: "terasmus",
        enforceEnterpriseNaming: true
      }
    });
    expect(goodRepo.statusCode).toBe(201);

    // Create feature branch
    const branchRes = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos/azure-level3-ai-agent-terasmus-asia/branches`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        fromBranch: "main",
        newBranch: "feature/terasmus-asia-dev-aks"
      }
    });
    expect(branchRes.statusCode).toBe(201);

    // Block direct push to prd / main
    const blockedPrdPush = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos/azure-level3-ai-agent-terasmus-asia/commit`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        branch: "main",
        message: "direct push attempt",
        strategy: "direct_dev",
        environmentCode: "prd",
        changes: [{ path: "README.md", content: "hi" }]
      }
    });
    expect(blockedPrdPush.statusCode).toBe(403);

    // Block commit containing secret
    const blockedSecret = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos/azure-level3-ai-agent-terasmus-asia/commit`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        branch: "feature/terasmus-asia-dev-aks",
        message: "leaked secret",
        strategy: "pr",
        changes: [{ path: "terraform/main.tf", content: 'client_secret = "mySecretValue12345"' }]
      }
    });
    expect(blockedSecret.statusCode).toBe(422);

    // Atomic commit to feature branch
    const commitRes = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos/azure-level3-ai-agent-terasmus-asia/commit`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        branch: "feature/terasmus-asia-dev-aks",
        message: "feat: add AKS infrastructure",
        strategy: "pr",
        environmentCode: "dev",
        changes: [
          { path: "environments/dev/terraform.tfvars", content: 'environment = "dev"\n' },
          { path: "terraform/main.tf", content: 'module "aks" {}\n' }
        ]
      }
    });
    expect(commitRes.statusCode).toBe(201);
    expect(ghCapturedCommits[0].entries.map((e) => e.path)).toEqual([
      "environments/dev/terraform.tfvars",
      "terraform/main.tf"
    ]);

    // Create Pull Request and sync merged status
    const prRes = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${connId}/repos/azure-level3-ai-agent-terasmus-asia/pull-requests`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "enterprise-azure",
        title: "[L3][AI-AGENT][TERASMUS][ASIA][DEV] Add AKS infrastructure",
        description: "Provision AKS using AVM",
        sourceBranch: "feature/terasmus-asia-dev-aks",
        targetBranch: "main"
      }
    });
    expect(prRes.statusCode).toBe(201);
    const prRecordId = prRes.json().id as string;

    ghPrStatus = "closed";
    ghPrMerged = true;
    const syncRes = await built.app.inject({
      method: "POST",
      url: `/api/git/pull-requests/${prRecordId}/sync`,
      headers: { cookie: adminCookie },
      payload: {
        connectionId: connId,
        organization: "enterprise-azure",
        repository: "azure-level3-ai-agent-terasmus-asia"
      }
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().pullRequest.status).toBe("merged");
  });

  it("connects Azure DevOps, lists projects, and pushes add/edit changes accurately", async () => {
    const connectAdo = await built.app.inject({
      method: "POST",
      url: "/api/git/connections",
      headers: { cookie: adminCookie },
      payload: {
        provider: "azure_devops",
        authMethod: "ado_oauth",
        organization: "myorg",
        project: "CloudPlatform",
        baseUrl: `${baseUrl}/ado`,
        token: "ado-oauth-bearer-token"
      }
    });
    expect(connectAdo.statusCode).toBe(201);
    const adoConnId = connectAdo.json().connection.id as string;

    const projectsRes = await built.app.inject({
      method: "GET",
      url: `/api/git/connections/${adoConnId}/projects`
    });
    expect(projectsRes.statusCode).toBe(200);
    expect(projectsRes.json().projects[0].name).toBe("CloudPlatform");

    const pushRes = await built.app.inject({
      method: "POST",
      url: `/api/git/connections/${adoConnId}/repos/azure-level2-asia/commit`,
      headers: { cookie: adminCookie },
      payload: {
        organization: "myorg",
        project: "CloudPlatform",
        branch: "develop",
        message: "chore: update README and add main.tf",
        strategy: "direct_dev",
        environmentCode: "dev",
        changes: [
          { path: "README.md", content: "# Updated\n" },
          { path: "terraform/main.tf", content: "# Network\n" }
        ]
      }
    });
    expect(pushRes.statusCode).toBe(201);
    expect(adoCapturedPushes[0].changes).toEqual([
      {
        changeType: "edit",
        item: { path: "/README.md" },
        newContent: { content: "# Updated\n", contentType: "rawtext" }
      },
      {
        changeType: "add",
        item: { path: "/terraform/main.tf" },
        newContent: { content: "# Network\n", contentType: "rawtext" }
      }
    ]);
  });

  it("reports auth capabilities, auto-discovers GitHub orgs when blank, normalizes ADO URLs, and updates org/project", async () => {
    const capsRes = await built.app.inject({ method: "GET", url: "/api/git/auth-capabilities" });
    expect(capsRes.statusCode).toBe(200);
    expect(capsRes.json()).toEqual({
      githubOAuthConfigured: false,
      adoOAuthConfigured: false
    });

    const ghAuto = await built.app.inject({
      method: "POST",
      url: "/api/git/connections",
      headers: { cookie: adminCookie },
      payload: {
        provider: "github",
        authMethod: "pat_encrypted",
        organization: "",
        baseUrl: `${baseUrl}/gh`,
        token: "ghp_autoDiscoverToken1234"
      }
    });
    expect(ghAuto.statusCode).toBe(201);
    expect(ghAuto.json().connection.organization).toBe("octo-admin");
    expect(
      ghAuto.json().discoveredOrganizations.map((o: { name: string }) => o.name)
    ).toEqual(expect.arrayContaining(["octo-admin", "enterprise-azure"]));

    const adoUrl = await built.app.inject({
      method: "POST",
      url: "/api/git/connections",
      headers: { cookie: adminCookie },
      payload: {
        provider: "azure_devops",
        authMethod: "pat_encrypted",
        organization: "https://dev.azure.com/myorg/",
        baseUrl: `${baseUrl}/ado`,
        token: "ado-auto-project-token"
      }
    });
    expect(adoUrl.statusCode).toBe(201);
    expect(adoUrl.json().connection.organization).toBe("myorg");
    expect(adoUrl.json().connection.project).toBe("CloudPlatform");

    const patchRes = await built.app.inject({
      method: "PATCH",
      url: `/api/git/connections/${ghAuto.json().connection.id}`,
      headers: { cookie: adminCookie },
      payload: { organization: "https://github.com/octo-admin" }
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().connection.organization).toBe("octo-admin");
  });
});

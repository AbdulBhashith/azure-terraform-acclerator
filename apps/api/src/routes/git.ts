import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  derivePipelineName,
  validateEnterpriseRepoName,
  type EnterpriseRegion,
  type HierarchyLevel,
  type Level3WorkloadKind
} from "@tfai/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import { gitConnections, landingZoneRepositories, pullRequests } from "../db/schema.js";
import { createAdapterFromParams, resolveGitAdapter } from "../services/git/factory.js";
import { GitProviderError } from "../services/git/types.js";
import { recordAuditLog } from "../services/security/audit.js";
import { encryptSecret, scanForPotentialSecrets } from "../services/security/crypto.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";

const OAUTH_STATE_COOKIE = "tfai_oauth_state";

const connectGitSchema = z.object({
  provider: z.enum(["github", "azure_devops", "gitea"]),
  authMethod: z.enum(["github_app", "oauth", "ado_oauth", "pat_encrypted"]).default("oauth"),
  organization: z.string().trim().default(""),
  project: z.string().trim().optional().nullable(),
  baseUrl: z.string().trim().url().optional(),
  token: z.string().trim().min(4)
});

const updateGitConnSchema = z.object({
  organization: z.string().trim().min(1).optional(),
  project: z.string().trim().optional().nullable()
});

function normalizeOrgInput(provider: "github" | "azure_devops" | "gitea", raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (provider === "github") {
    const ghMatch = trimmed.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)/i);
    return ghMatch ? ghMatch[1] : trimmed;
  }
  if (provider === "gitea") {
    const giteaMatch = trimmed.match(/^https?:\/\/[^/]+\/([^/]+)/i);
    return giteaMatch ? giteaMatch[1] : trimmed;
  }
  const adoDevMatch = trimmed.match(/^https?:\/\/dev\.azure\.com\/([^/]+)/i);
  if (adoDevMatch) return adoDevMatch[1];
  const adoVsMatch = trimmed.match(/^https?:\/\/([^/.]+)\.visualstudio\.com/i);
  if (adoVsMatch) return adoVsMatch[1];
  return trimmed;
}

const createRepoSchema = z.object({
  organization: z.string().trim().min(1),
  project: z.string().trim().optional().nullable(),
  name: z.string().trim().min(2).max(100),
  description: z.string().optional(),
  isPrivate: z.boolean().default(true),
  hierarchyLevel: z
    .enum(["shared", "level0", "level1", "level2", "platform_ai_gateway", "level3"])
    .optional(),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]).optional(),
  region: z.enum(["global", "americas", "asia", "australia"]).default("global"),
  application: z.string().optional(),
  enforceEnterpriseNaming: z.boolean().default(true)
});

const createBranchSchema = z.object({
  organization: z.string().trim().min(1),
  project: z.string().trim().optional().nullable(),
  fromBranch: z.string().trim().min(1).default("main"),
  newBranch: z.string().trim().min(2).max(120)
});

const commitSchema = z.object({
  organization: z.string().trim().min(1),
  project: z.string().trim().optional().nullable(),
  branch: z.string().trim().min(1),
  message: z.string().trim().min(3),
  strategy: z.enum(["pr", "direct_dev"]).default("pr"),
  environmentCode: z.string().trim().optional(),
  changes: z
    .array(
      z.object({
        path: z.string().trim().min(1),
        content: z.string(),
        delete: z.boolean().optional()
      })
    )
    .min(1)
});

const createPrSchema = z.object({
  organization: z.string().trim().min(1),
  project: z.string().trim().optional().nullable(),
  title: z.string().trim().min(3).max(200),
  description: z.string().default(""),
  sourceBranch: z.string().trim().min(1),
  targetBranch: z.string().trim().min(1).default("main"),
  changesetId: z.string().optional()
});

function handleGitError(reply: FastifyReply, err: unknown) {
  if (err instanceof GitProviderError) {
    return reply.code(err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 502).send({
      error: err.message,
      provider: err.provider
    });
  }
  return reply.code(500).send({ error: (err as Error).message });
}

export function registerGitRoutes(app: FastifyInstance, db: AppDb, config: AppConfig): void {
  // 0. Non-sensitive auth capabilities for guided onboarding
  app.get("/api/git/auth-capabilities", async () => ({
    githubOAuthConfigured: Boolean(config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET),
    adoOAuthConfigured: Boolean(config.ADO_CLIENT_ID && config.ADO_CLIENT_SECRET)
  }));

  // 1. OAuth Web Flow initiation & callback
  app.get<{ Params: { provider: string }; Querystring: { org?: string } }>(
    "/api/git/oauth/:provider/start",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const provider = request.params.provider;
      const nonce = crypto.randomBytes(16).toString("hex");
      const org = request.query.org ?? "";
      const statePayload = Buffer.from(JSON.stringify({ nonce, provider, org })).toString("base64url");
      const sig = crypto
        .createHmac("sha256", config.resolvedSessionSecret)
        .update(statePayload)
        .digest("base64url");
      const signedState = `${statePayload}.${sig}`;

      reply.setCookie(OAUTH_STATE_COOKIE, signedState, {
        httpOnly: true,
        sameSite: "lax",
        path: "/api/git/oauth"
      });

      if (provider === "github") {
        if (!config.GITHUB_CLIENT_ID || !config.GITHUB_CLIENT_SECRET) {
          return reply.code(400).send({
            error:
              "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env."
          });
        }
        const url = new URL("https://github.com/login/oauth/authorize");
        url.searchParams.set("client_id", config.GITHUB_CLIENT_ID);
        url.searchParams.set("redirect_uri", config.GITHUB_REDIRECT_URI);
        url.searchParams.set("scope", "repo read:org");
        url.searchParams.set("state", signedState);
        return { authorizeUrl: url.toString() };
      }

      if (provider === "azure_devops") {
        if (!config.ADO_CLIENT_ID || !config.ADO_CLIENT_SECRET) {
          return reply.code(400).send({
            error:
              "Azure DevOps Entra OAuth is not configured. Set ADO_CLIENT_ID, ADO_CLIENT_SECRET, and ADO_TENANT_ID in .env."
          });
        }
        const tenant = config.ADO_TENANT_ID || "organizations";
        const url = new URL(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`);
        url.searchParams.set("client_id", config.ADO_CLIENT_ID);
        url.searchParams.set("response_type", "code");
        url.searchParams.set("redirect_uri", config.ADO_REDIRECT_URI);
        url.searchParams.set("scope", "499b84ac-1321-427f-aa17-267ca6975798/user_impersonation offline_access");
        url.searchParams.set("state", signedState);
        return { authorizeUrl: url.toString() };
      }

      return reply.code(400).send({ error: `Unsupported OAuth provider '${provider}'` });
    }
  );

  app.get<{
    Params: { provider: string };
    Querystring: { code?: string; state?: string; error?: string };
  }>("/api/git/oauth/:provider/callback", async (request, reply) => {
    const { provider } = request.params;
    const { code, state, error } = request.query;
    if (error) {
      return reply.code(400).send({ error: `OAuth authorization denied: ${error}` });
    }
    const cookieState = request.cookies?.[OAUTH_STATE_COOKIE];
    if (!code || !state || !cookieState || state !== cookieState) {
      return reply.code(400).send({ error: "Invalid or expired OAuth CSRF state" });
    }
    const [payloadPart, sigPart] = state.split(".");
    const expectedSig = crypto
      .createHmac("sha256", config.resolvedSessionSecret)
      .update(payloadPart)
      .digest("base64url");
    if (sigPart !== expectedSig) {
      return reply.code(400).send({ error: "OAuth state signature mismatch" });
    }
    const decoded = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as {
      org?: string;
    };

    if (provider === "github") {
      if (!config.GITHUB_CLIENT_ID || !config.GITHUB_CLIENT_SECRET) {
        return reply.code(400).send({ error: "GitHub OAuth not configured" });
      }
      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: config.GITHUB_CLIENT_ID,
          client_secret: config.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: config.GITHUB_REDIRECT_URI
        })
      });
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
      if (!tokenJson.access_token) {
        return reply.code(502).send({ error: tokenJson.error_description ?? "GitHub token exchange failed" });
      }
      const adapter = createAdapterFromParams({
        provider: "github",
        authMethod: "oauth",
        token: tokenJson.access_token,
        organization: decoded.org || "",
        baseUrl: "https://api.github.com"
      });
      const validation = await adapter.validateConnection();
      const org = decoded.org || validation.authenticatedIdentity;
      const now = new Date().toISOString();
      await db.insert(gitConnections).values({
        id: crypto.randomUUID(),
        provider: "github",
        authMethod: "oauth",
        organization: org,
        project: null,
        baseUrl: "https://api.github.com",
        encryptedTokenPayload: encryptSecret(tokenJson.access_token, config.resolvedEncryptionKey),
        scopesJson: JSON.stringify(validation.scopes),
        status: "connected",
        lastValidatedAt: now,
        createdBy: validation.authenticatedIdentity,
        createdAt: now,
        updatedAt: now
      });
      return reply.redirect(`${config.WEB_ORIGIN}/onboarding?step=git&connected=github`);
    }

    if (provider === "azure_devops") {
      if (!config.ADO_CLIENT_ID || !config.ADO_CLIENT_SECRET) {
        return reply.code(400).send({ error: "Azure DevOps OAuth not configured" });
      }
      const tenant = config.ADO_TENANT_ID || "organizations";
      const form = new URLSearchParams({
        client_id: config.ADO_CLIENT_ID,
        client_secret: config.ADO_CLIENT_SECRET,
        code,
        redirect_uri: config.ADO_REDIRECT_URI,
        grant_type: "authorization_code"
      });
      const tokenRes = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString()
      });
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string };
      if (!tokenJson.access_token) {
        return reply.code(502).send({ error: tokenJson.error_description ?? "ADO token exchange failed" });
      }
      const org = decoded.org || "";
      const adapter = createAdapterFromParams({
        provider: "azure_devops",
        authMethod: "ado_oauth",
        token: tokenJson.access_token,
        organization: org,
        baseUrl: "https://dev.azure.com"
      });
      const validation = await adapter.validateConnection();
      const now = new Date().toISOString();
      await db.insert(gitConnections).values({
        id: crypto.randomUUID(),
        provider: "azure_devops",
        authMethod: "ado_oauth",
        organization: org,
        project: null,
        baseUrl: "https://dev.azure.com",
        encryptedTokenPayload: encryptSecret(tokenJson.access_token, config.resolvedEncryptionKey),
        scopesJson: JSON.stringify(validation.scopes),
        status: "connected",
        lastValidatedAt: now,
        createdBy: validation.authenticatedIdentity,
        createdAt: now,
        updatedAt: now
      });
      return reply.redirect(`${config.WEB_ORIGIN}/onboarding?step=git&connected=azure_devops`);
    }

    return reply.code(400).send({ error: `Unsupported OAuth provider '${provider}'` });
  });

  // 2. Git Connection management
  app.get("/api/git/connections", async () => {
    const rows = await db.select().from(gitConnections).orderBy(desc(gitConnections.createdAt));
    return {
      connections: rows.map((c) => ({
        id: c.id,
        provider: c.provider,
        authMethod: c.authMethod,
        organization: c.organization,
        project: c.project,
        baseUrl: c.baseUrl,
        scopes: JSON.parse(c.scopesJson) as string[],
        status: c.status,
        lastValidatedAt: c.lastValidatedAt,
        createdAt: c.createdAt
      }))
    };
  });

  app.post(
    "/api/git/connections",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = connectGitSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      const { provider, authMethod, token } = parsed.data;
      const requestedOrg = normalizeOrgInput(provider, parsed.data.organization);
      if (provider === "azure_devops" && !requestedOrg) {
        return reply.code(400).send({
          error: "Azure DevOps organization name (e.g. 'my-org' or https://dev.azure.com/my-org) is required."
        });
      }

      const baseUrl =
        parsed.data.baseUrl ??
        (provider === "github"
          ? "https://api.github.com"
          : provider === "gitea"
            ? "http://localhost:3000"
            : "https://dev.azure.com");

      try {
        const adapter = createAdapterFromParams({
          provider,
          authMethod,
          token,
          organization: requestedOrg,
          baseUrl
        });
        const validation = await adapter.validateConnection();
        const discoveredOrganizations = await adapter.listOrganizations().catch(() => []);
        const organization =
          requestedOrg ||
          discoveredOrganizations[0]?.name ||
          validation.authenticatedIdentity;

        const discoveredProjects =
          provider === "azure_devops" && organization
            ? await adapter.listProjects(organization).catch(() => [])
            : [];
        const project =
          parsed.data.project?.trim() || discoveredProjects[0]?.name || null;

        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const encrypted = encryptSecret(token, config.resolvedEncryptionKey);

        await db.insert(gitConnections).values({
          id,
          provider,
          authMethod,
          organization,
          project,
          baseUrl,
          encryptedTokenPayload: encrypted,
          scopesJson: JSON.stringify(validation.scopes),
          status: "connected",
          lastValidatedAt: now,
          createdBy: session.email,
          createdAt: now,
          updatedAt: now
        });

        await recordAuditLog(db, {
          session,
          action: "git.connection.create",
          targetType: "git_connection",
          targetId: id,
          outcome: "success",
          details: { provider, organization, project, authMethod, identity: validation.authenticatedIdentity },
          request
        });

        return reply.code(201).send({
          connection: {
            id,
            provider,
            authMethod,
            organization,
            project,
            baseUrl,
            scopes: validation.scopes,
            status: "connected",
            lastValidatedAt: now,
            createdAt: now
          },
          validation,
          discoveredOrganizations,
          discoveredProjects
        });
      } catch (err) {
        await recordAuditLog(db, {
          session,
          action: "git.connection.create",
          targetType: "git_connection",
          targetId: requestedOrg || provider,
          outcome: "error",
          details: { provider, message: (err as Error).message },
          request
        });
        return handleGitError(reply, err);
      }
    }
  );

  app.patch<{ Params: { id: string } }>(
    "/api/git/connections/:id",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const parsed = updateGitConnSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid payload" });
      }
      const existing = await db
        .select()
        .from(gitConnections)
        .where(eq(gitConnections.id, request.params.id))
        .get();
      if (!existing) {
        return reply.code(404).send({ error: "Git connection not found" });
      }
      const provider = existing.provider as "github" | "azure_devops" | "gitea";
      const nextOrg = parsed.data.organization
        ? normalizeOrgInput(provider, parsed.data.organization)
        : existing.organization;
      const nextProject =
        parsed.data.project !== undefined ? parsed.data.project : existing.project;
      const now = new Date().toISOString();
      await db
        .update(gitConnections)
        .set({ organization: nextOrg, project: nextProject ?? null, updatedAt: now })
        .where(eq(gitConnections.id, existing.id));

      return {
        connection: {
          id: existing.id,
          provider: existing.provider,
          authMethod: existing.authMethod,
          organization: nextOrg,
          project: nextProject ?? null,
          baseUrl: existing.baseUrl,
          scopes: JSON.parse(existing.scopesJson) as string[],
          status: existing.status,
          lastValidatedAt: existing.lastValidatedAt,
          createdAt: existing.createdAt
        }
      };
    }
  );

  app.post<{ Params: { id: string } }>(
    "/api/git/connections/:id/validate",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      try {
        const { adapter } = await resolveGitAdapter(db, config, request.params.id);
        const validation = await adapter.validateConnection();
        const now = new Date().toISOString();
        await db
          .update(gitConnections)
          .set({ status: "connected", lastValidatedAt: now, updatedAt: now })
          .where(eq(gitConnections.id, request.params.id));
        return { validation };
      } catch (err) {
        await db
          .update(gitConnections)
          .set({ status: "error", updatedAt: new Date().toISOString() })
          .where(eq(gitConnections.id, request.params.id));
        return handleGitError(reply, err);
      }
    }
  );

  app.delete<{ Params: { id: string } }>(
    "/api/git/connections/:id",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      await db.delete(gitConnections).where(eq(gitConnections.id, request.params.id));
      await recordAuditLog(db, {
        session,
        action: "git.connection.delete",
        targetType: "git_connection",
        targetId: request.params.id,
        outcome: "success",
        request
      });
      return reply.code(200).send({ ok: true });
    }
  );

  // 3. Orgs, Projects, Repos, Branches, Tree, Commits
  app.get<{ Params: { id: string } }>(
    "/api/git/connections/:id/orgs",
    async (request, reply) => {
      try {
        const { adapter } = await resolveGitAdapter(db, config, request.params.id);
        const organizations = await adapter.listOrganizations();
        return { organizations };
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.get<{ Params: { id: string }; Querystring: { org?: string } }>(
    "/api/git/connections/:id/projects",
    async (request, reply) => {
      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
        const projects = await adapter.listProjects(request.query.org || connection.organization);
        return { projects };
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.get<{ Params: { id: string }; Querystring: { org?: string; project?: string } }>(
    "/api/git/connections/:id/repos",
    async (request, reply) => {
      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
        const repositories = await adapter.listRepositories(
          request.query.org || connection.organization,
          request.query.project ?? connection.project
        );
        return { repositories };
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    "/api/git/connections/:id/repos",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = createRepoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid repo input" });
      }
      const data = parsed.data;
      if (data.enforceEnterpriseNaming && !validateEnterpriseRepoName(data.name)) {
        return reply.code(400).send({
          error: `Repository name '${data.name}' violates enterprise naming conventions (e.g., azure-level0-bootstrap, azure-level2-asia, azure-platform-ai-gateway-asia, azure-level3-ai-agent-<app>-<region>).`
        });
      }

      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
        const created = await adapter.createRepository({
          organization: data.organization,
          project: data.project ?? connection.project,
          name: data.name,
          description: data.description,
          isPrivate: data.isPrivate
        });

        const level = (data.hierarchyLevel ?? "level3") as HierarchyLevel;
        let pipelineName: string | null = null;
        try {
          pipelineName = derivePipelineName({
            level,
            region: data.region as EnterpriseRegion,
            workloadKind: data.workloadKind as Level3WorkloadKind | undefined,
            application: data.application
          });
        } catch {
          pipelineName = null;
        }

        const now = new Date().toISOString();
        const existingLocal = await db
          .select()
          .from(landingZoneRepositories)
          .where(eq(landingZoneRepositories.repoName, created.name))
          .get();

        if (!existingLocal) {
          await db.insert(landingZoneRepositories).values({
            id: crypto.randomUUID(),
            gitConnectionId: connection.id,
            hierarchyLevel: level,
            workloadKind: data.workloadKind ?? null,
            repoName: created.name,
            remoteRepoId: created.id,
            defaultBranch: created.defaultBranch,
            region: data.region,
            pipelineName,
            initializedAt: now,
            createdAt: now
          });
        }

        await recordAuditLog(db, {
          session,
          action: "git.repository.create",
          targetType: "repository",
          targetId: created.name,
          outcome: "success",
          details: { provider: connection.provider, level, region: data.region },
          request
        });

        return reply.code(201).send({ repository: created });
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.get<{
    Params: { id: string; repo: string };
    Querystring: { org?: string; project?: string };
  }>("/api/git/connections/:id/repos/:repo/branches", async (request, reply) => {
    try {
      const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
      const branches = await adapter.listBranches({
        organization: request.query.org || connection.organization,
        project: request.query.project ?? connection.project,
        repository: request.params.repo
      });
      return { branches };
    } catch (err) {
      return handleGitError(reply, err);
    }
  });

  app.get<{
    Params: { id: string; repo: string };
    Querystring: { org?: string; project?: string; branch?: string };
  }>("/api/git/connections/:id/repos/:repo/tree", async (request, reply) => {
    try {
      const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
      const entries = await adapter.getTree(
        {
          organization: request.query.org || connection.organization,
          project: request.query.project ?? connection.project,
          repository: request.params.repo
        },
        request.query.branch || "main"
      );
      return { entries };
    } catch (err) {
      return handleGitError(reply, err);
    }
  });

  app.get<{
    Params: { id: string; repo: string };
    Querystring: { org?: string; project?: string; branch?: string };
  }>("/api/git/connections/:id/repos/:repo/commits", async (request, reply) => {
    try {
      const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
      const commits = await adapter.getCommitHistory(
        {
          organization: request.query.org || connection.organization,
          project: request.query.project ?? connection.project,
          repository: request.params.repo
        },
        request.query.branch || "main"
      );
      return { commits };
    } catch (err) {
      return handleGitError(reply, err);
    }
  });

  app.post<{ Params: { id: string; repo: string } }>(
    "/api/git/connections/:id/repos/:repo/branches",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = createBranchSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid branch payload" });
      }
      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
        const branch = await adapter.createBranch(
          {
            organization: parsed.data.organization,
            project: parsed.data.project ?? connection.project,
            repository: request.params.repo
          },
          parsed.data.fromBranch,
          parsed.data.newBranch
        );
        await recordAuditLog(db, {
          session,
          action: "git.branch.create",
          targetType: "repository",
          targetId: `${request.params.repo}:${branch.name}`,
          outcome: "success",
          request
        });
        return reply.code(201).send({ branch });
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string; repo: string } }>(
    "/api/git/connections/:id/repos/:repo/commit",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = commitSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid commit payload" });
      }
      const data = parsed.data;

      if (
        data.strategy === "direct_dev" &&
        (data.environmentCode?.toLowerCase() === "prd" ||
          data.branch === "main" ||
          data.branch === "master")
      ) {
        await recordAuditLog(db, {
          session,
          action: "git.commit.blocked_direct_protected",
          targetType: "repository",
          targetId: `${request.params.repo}:${data.branch}`,
          outcome: "denied",
          details: { environmentCode: data.environmentCode },
          request
        });
        return reply.code(403).send({
          error:
            "Production ('prd') and default branch changes must be pushed to a feature branch and submitted via Pull Request."
        });
      }

      for (const change of data.changes) {
        if (!change.delete) {
          const findings = scanForPotentialSecrets(change.content);
          if (findings.length > 0) {
            await recordAuditLog(db, {
              session,
              action: "git.commit.secret_scan_blocked",
              targetType: "repository",
              targetId: `${request.params.repo}:${change.path}`,
              outcome: "denied",
              details: { findings },
              request
            });
            return reply.code(422).send({
              error: `Secret scan blocked commit: potential secret detected in ${change.path} (${findings
                .map((f) => `${f.rule}@L${f.line}`)
                .join(", ")})`
            });
          }
        }
      }

      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
        const result = await adapter.commitFiles(
          {
            organization: data.organization,
            project: data.project ?? connection.project,
            repository: request.params.repo
          },
          data.branch,
          data.message,
          data.changes
        );

        await recordAuditLog(db, {
          session,
          action: "git.commit.push",
          targetType: "repository",
          targetId: `${request.params.repo}:${data.branch}`,
          outcome: "success",
          details: { commitSha: result.commitSha, files: data.changes.map((c) => c.path) },
          request
        });

        return reply.code(201).send(result);
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string; repo: string } }>(
    "/api/git/connections/:id/repos/:repo/pull-requests",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = createPrSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid PR payload" });
      }
      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, request.params.id);
        const pr = await adapter.createPullRequest(
          {
            organization: parsed.data.organization,
            project: parsed.data.project ?? connection.project,
            repository: request.params.repo
          },
          {
            title: parsed.data.title,
            description: parsed.data.description,
            sourceBranch: parsed.data.sourceBranch,
            targetBranch: parsed.data.targetBranch
          }
        );

        const repoRow = await db
          .select()
          .from(landingZoneRepositories)
          .where(eq(landingZoneRepositories.repoName, request.params.repo))
          .get();

        const prRecordId = crypto.randomUUID();
        const now = new Date().toISOString();
        await db.insert(pullRequests).values({
          id: prRecordId,
          changesetId: parsed.data.changesetId ?? "manual",
          repositoryId: repoRow?.id ?? `${connection.id}:${request.params.repo}`,
          providerPrId: pr.providerPrId,
          prNumber: pr.prNumber,
          title: pr.title,
          sourceBranch: pr.sourceBranch,
          targetBranch: pr.targetBranch,
          prUrl: pr.url,
          status: pr.status,
          lastSyncedAt: now
        });

        await recordAuditLog(db, {
          session,
          action: "git.pull_request.create",
          targetType: "pull_request",
          targetId: prRecordId,
          outcome: "success",
          details: { repo: request.params.repo, prNumber: pr.prNumber, title: pr.title },
          request
        });

        return reply.code(201).send({ id: prRecordId, pullRequest: pr });
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );

  app.get("/api/git/pull-requests", async () => {
    const rows = await db.select().from(pullRequests).orderBy(desc(pullRequests.lastSyncedAt));
    return { pullRequests: rows };
  });

  app.post<{ Params: { id: string } }>(
    "/api/git/pull-requests/:id/sync",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const existing = await db
        .select()
        .from(pullRequests)
        .where(eq(pullRequests.id, request.params.id))
        .get();
      if (!existing) {
        return reply.code(404).send({ error: "Pull request record not found" });
      }

      const body = (request.body ?? {}) as {
        connectionId?: string;
        organization?: string;
        project?: string;
        repository?: string;
      };

      let connectionId = body.connectionId;
      let repoName = body.repository;
      if (!connectionId || !repoName) {
        const repoRow = await db
          .select()
          .from(landingZoneRepositories)
          .where(eq(landingZoneRepositories.id, existing.repositoryId))
          .get();
        if (repoRow) {
          connectionId = connectionId ?? repoRow.gitConnectionId;
          repoName = repoName ?? repoRow.repoName;
        } else if (existing.repositoryId.includes(":")) {
          const [cid, rname] = existing.repositoryId.split(":");
          connectionId = connectionId ?? cid;
          repoName = repoName ?? rname;
        }
      }
      if (!connectionId || !repoName) {
        return reply.code(400).send({ error: "connectionId and repository required to sync PR" });
      }

      try {
        const { adapter, connection } = await resolveGitAdapter(db, config, connectionId);
        const live = await adapter.getPullRequestStatus(
          {
            organization: body.organization || connection.organization,
            project: body.project ?? connection.project,
            repository: repoName
          },
          String(existing.prNumber)
        );
        const now = new Date().toISOString();
        await db
          .update(pullRequests)
          .set({ status: live.status, lastSyncedAt: now })
          .where(eq(pullRequests.id, existing.id));
        return { pullRequest: { ...existing, status: live.status, lastSyncedAt: now }, live };
      } catch (err) {
        return handleGitError(reply, err);
      }
    }
  );
}

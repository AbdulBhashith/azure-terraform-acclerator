import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { RegionalZone } from "@tfai/shared";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import { landingZoneRepositories } from "../db/schema.js";
import {
  loadAiLandingZoneBaselines,
  synthesizeAgentLandingZone,
  synthesizeRegionalAiGateway,
  synthesizeTraditionalAiWorkload,
  validateGatewayIntegration
} from "../services/ai-lz/ai-lz-service.js";
import { resolveGitAdapter } from "../services/git/factory.js";
import { registerWorkloadWithEnvironment } from "../services/landing-zone/hierarchy-service.js";
import { recordAuditLog } from "../services/security/audit.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";
import { formatHclRecord, mergeHclFiles } from "../services/terraform/hcl-bridge.js";
import { validateTerraformWorkspace } from "../services/terraform/validator.js";

const gatewaySchema = z.object({
  region: z.enum(["americas", "asia", "australia"]),
  azureLocation: z.string().trim().min(2),
  environment: z.string().default("prd"),
  apimSku: z.enum(["Developer_1", "StandardV2_1", "Premium_1", "PremiumV2_1"]).default("StandardV2_1"),
  vnetMode: z.enum(["Internal", "External"]).default("Internal"),
  tokensPerMinuteQuota: z.coerce.number().int().min(1000).default(100000),
  approvedModels: z.array(z.string()).default(["gpt-4o", "gpt-4o-mini"]),
  costCenter: z.string().default("CC-AI-PLATFORM"),
  gitConnectionId: z.string().optional(),
  createPullRequest: z.boolean().default(true)
});

const agentSchema = z.object({
  application: z.string().trim().min(2),
  region: z.enum(["americas", "asia", "australia"]),
  azureLocation: z.string().trim().min(2),
  environment: z.string().trim().min(2),
  deploymentMode: z.enum(["ailz-integrated", "standalone"]).default("ailz-integrated"),
  computeRuntime: z.enum(["container-apps", "aks", "foundry-hosted"]).default("container-apps"),
  deploySearchService: z.boolean().default(true),
  deployCosmosDb: z.boolean().default(true),
  deployPostgresql: z.boolean().default(false),
  primaryGatewayRegion: z.enum(["americas", "asia", "australia"]),
  failoverGatewayRegion: z.enum(["americas", "asia", "australia"]).nullable().optional(),
  approveCrossRegionFailover: z.boolean().default(false),
  crossRegionResidencyApproved: z.boolean().default(false),
  requestedModels: z.array(z.string()).default(["gpt-4o"]),
  costCenter: z.string().default("CC-AI-AGENT"),
  gitConnectionId: z.string().optional()
});

const traditionalSchema = z.object({
  application: z.string().trim().min(2),
  workloadKind: z.enum(["ai-ml", "ai-rag"]).default("ai-ml"),
  pattern: z.enum(["aiml_ptn", "composable_avm"]).default("composable_avm"),
  region: z.enum(["americas", "asia", "australia"]),
  azureLocation: z.string().trim().min(2),
  environment: z.string().trim().min(2),
  includeAzureMl: z.boolean().default(true),
  includeFoundry: z.boolean().default(true),
  includeAiSearch: z.boolean().default(false),
  primaryGatewayRegion: z.enum(["americas", "asia", "australia"]),
  requestedModels: z.array(z.string()).default(["gpt-4o"]),
  costCenter: z.string().default("CC-AI-ML"),
  gitConnectionId: z.string().optional()
});

export function registerAiLandingZoneRoutes(
  app: FastifyInstance,
  db: AppDb,
  config: AppConfig
): void {
  app.get("/api/ai-lz/baselines", async () => {
    const baselines = loadAiLandingZoneBaselines();
    const gateways = await db
      .select()
      .from(landingZoneRepositories)
      .where(eq(landingZoneRepositories.hierarchyLevel, "platform_ai_gateway"));
    return { ...baselines, deployedGateways: gateways };
  });

  app.post("/api/ai-lz/gateway/preview", async (request, reply) => {
    const parsed = gatewaySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid gateway input" });
    }
    try {
      const synth = synthesizeRegionalAiGateway(parsed.data);
      const mergeResult = await mergeHclFiles(
        { existingFiles: {}, proposedFiles: synth.files, resolutionMode: "safe_merge" },
        config.HCL_ENGINE_BIN
      );
      const referencedModuleFiles = await formatHclRecord(
        synth.referencedModuleFiles,
        config.HCL_ENGINE_BIN
      );
      const validation = await validateTerraformWorkspace({
        files: mergeResult.mergedFiles,
        referencedModuleFiles,
        region: parsed.data.region,
        azureLocation: parsed.data.azureLocation,
        environment: parsed.data.environment,
        terraformBin: config.TERRAFORM_BIN,
        hclEngineBin: config.HCL_ENGINE_BIN
      });
      return { ...synth, referencedModuleFiles, mergeResult, validation };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  app.post(
    "/api/ai-lz/gateway/provision",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = gatewaySchema.safeParse(request.body);
      if (!parsed.success || !parsed.data.gitConnectionId) {
        return reply.code(400).send({ error: "gitConnectionId and valid gateway config are required" });
      }

      try {
        const synth = synthesizeRegionalAiGateway(parsed.data);
        const { adapter, connection } = await resolveGitAdapter(
          db,
          config,
          parsed.data.gitConnectionId
        );
        const repoName = synth.derivedNames.repositoryName;
        const repos = await adapter.listRepositories(connection.organization, connection.project);
        let repo = repos.find((r) => r.name === repoName);
        let justCreated = false;
        if (!repo) {
          repo = await adapter.createRepository({
            organization: connection.organization,
            project: connection.project,
            name: repoName,
            description: `Shared Regional AI Gateway for ${parsed.data.region}`,
            isPrivate: true
          });
          justCreated = true;
        }
        const repoRef = {
          organization: connection.organization,
          project: connection.project,
          repository: repo.name,
          remoteRepoId: repo.id
        };
        const branch = parsed.data.createPullRequest
          ? `feature/init-ai-gateway-${parsed.data.region}`
          : repo.defaultBranch || "main";
        if (parsed.data.createPullRequest) {
          const branches = await adapter.listBranches(repoRef);
          if (!branches.some((b) => b.name === branch)) {
            await adapter.createBranch(repoRef, repo.defaultBranch || "main", branch);
          }
        }
        const mergeRes = await mergeHclFiles(
          {
            existingFiles: {},
            proposedFiles: synth.files,
            resolutionMode: justCreated ? "apply_approved_updates" : "safe_merge",
            approvedBlockKeys: justCreated ? ["file.README.md"] : undefined
          },
          config.HCL_ENGINE_BIN
        );
        const changes = Object.entries(mergeRes.mergedFiles).map(([p, content]) => ({
          path: p,
          content
        }));
        const commit = await adapter.commitFiles(
          repoRef,
          branch,
          `feat(ai-gateway): initialize ${repoName}`,
          changes
        );

        let pr = null;
        if (parsed.data.createPullRequest) {
          pr = await adapter.createPullRequest(repoRef, {
            title: `[PLATFORM][AI-GATEWAY][${parsed.data.region.toUpperCase()}][PRD] Initialize Regional AI Gateway`,
            description: `Baseline: \`Azure/terraform-ai-gateway-landing-zone@v1.0.3\`\nState Key: \`${synth.derivedNames.stateKey}\``,
            sourceBranch: branch,
            targetBranch: repo.defaultBranch || "main"
          });
        }

        const existing = await db
          .select()
          .from(landingZoneRepositories)
          .where(eq(landingZoneRepositories.repoName, repoName))
          .get();
        if (!existing) {
          await db.insert(landingZoneRepositories).values({
            id: crypto.randomUUID(),
            gitConnectionId: connection.id,
            hierarchyLevel: "platform_ai_gateway",
            workloadKind: null,
            repoName,
            remoteRepoId: repo.id,
            defaultBranch: repo.defaultBranch || "main",
            region: parsed.data.region,
            pipelineName: synth.derivedNames.pipelineName,
            initializedAt: new Date().toISOString(),
            createdAt: new Date().toISOString()
          });
        }

        await recordAuditLog(db, {
          session,
          action: "ai_lz.gateway.provision",
          targetType: "repository",
          targetId: repoName,
          outcome: "success",
          details: { region: parsed.data.region, commitSha: commit.commitSha },
          request
        });

        return reply.code(201).send({
          repository: repo,
          derivedNames: synth.derivedNames,
          commitSha: commit.commitSha,
          pullRequest: pr
        });
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    "/api/ai-lz/agent/preview",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const parsed = agentSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
      }
      try {
        const synth = synthesizeAgentLandingZone(parsed.data);
        const mergeResult = await mergeHclFiles(
          { existingFiles: {}, proposedFiles: synth.files, resolutionMode: "safe_merge" },
          config.HCL_ENGINE_BIN
        );
        const referencedModuleFiles = await formatHclRecord(
          synth.referencedModuleFiles,
          config.HCL_ENGINE_BIN
        );
        const validation = await validateTerraformWorkspace({
          files: mergeResult.mergedFiles,
          referencedModuleFiles,
          region: parsed.data.region,
          azureLocation: parsed.data.azureLocation,
          environment: parsed.data.environment,
          terraformBin: config.TERRAFORM_BIN,
          hclEngineBin: config.HCL_ENGINE_BIN
        });

        if (parsed.data.gitConnectionId) {
          await registerWorkloadWithEnvironment(db, {
            gitConnectionId: parsed.data.gitConnectionId,
            application: parsed.data.application,
            workloadKind: "ai-agent",
            region: parsed.data.region,
            environment: parsed.data.environment,
            architecturePattern:
              parsed.data.deploymentMode === "ailz-integrated"
                ? "agent_lz_ailz_integrated"
                : "agent_lz_standalone"
          });
        }
        return { ...synth, referencedModuleFiles, mergeResult, validation };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post(
    "/api/ai-lz/traditional/preview",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const parsed = traditionalSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
      }
      try {
        const synth = synthesizeTraditionalAiWorkload(parsed.data);
        const mergeResult = await mergeHclFiles(
          { existingFiles: {}, proposedFiles: synth.files, resolutionMode: "safe_merge" },
          config.HCL_ENGINE_BIN
        );
        const referencedModuleFiles = await formatHclRecord(
          synth.referencedModuleFiles,
          config.HCL_ENGINE_BIN
        );
        const validation = await validateTerraformWorkspace({
          files: mergeResult.mergedFiles,
          referencedModuleFiles,
          region: parsed.data.region,
          azureLocation: parsed.data.azureLocation,
          environment: parsed.data.environment,
          terraformBin: config.TERRAFORM_BIN,
          hclEngineBin: config.HCL_ENGINE_BIN
        });
        if (parsed.data.gitConnectionId) {
          await registerWorkloadWithEnvironment(db, {
            gitConnectionId: parsed.data.gitConnectionId,
            application: parsed.data.application,
            workloadKind: parsed.data.workloadKind,
            region: parsed.data.region,
            environment: parsed.data.environment,
            architecturePattern: parsed.data.pattern
          });
        }
        return { ...synth, referencedModuleFiles, mergeResult, validation };
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    }
  );

  app.post("/api/ai-lz/validate-gateway-binding", async (request) => {
    const body = request.body as {
      workloadRegion: RegionalZone;
      primaryGatewayRegion: RegionalZone;
      failoverGatewayRegion?: RegionalZone | null;
      approveCrossRegionFailover?: boolean;
      crossRegionResidencyApproved?: boolean;
      requestedModels: string[];
    };
    return validateGatewayIntegration(body);
  });
}

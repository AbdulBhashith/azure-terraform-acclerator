import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  deriveAllEnterpriseNames,
  formatEnterprisePullRequestTitle,
  formatFeatureBranchName
} from "@tfai/shared";

const namingQuerySchema = z.object({
  level: z.enum(["level0", "level1", "level2", "platform_ai_gateway", "level3"]),
  region: z.enum(["global", "americas", "asia", "australia"]),
  workloadKind: z.enum(["app", "ai-agent", "ai-ml", "ai-rag"]).optional(),
  application: z.string().optional(),
  environment: z.string().optional(),
  component: z.string().optional(),
  resourceSlug: z.string().optional(),
  summary: z.string().optional()
});

export function registerNamingRoutes(app: FastifyInstance): void {
  app.post("/api/naming/derive", async (request, reply) => {
    const parsed = namingQuerySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid naming request" });
    }
    try {
      const names = deriveAllEnterpriseNames(parsed.data);
      const branchName =
        parsed.data.region !== "global" && parsed.data.application && parsed.data.environment
          ? formatFeatureBranchName({
              application: parsed.data.application,
              region: parsed.data.region,
              environment: parsed.data.environment,
              resourceSlug: parsed.data.resourceSlug || "infrastructure"
            })
          : null;
      const pullRequestTitle = formatEnterprisePullRequestTitle({
        level: parsed.data.level,
        workloadKind: parsed.data.workloadKind,
        application: parsed.data.application,
        region: parsed.data.region,
        environment: parsed.data.environment,
        summary: parsed.data.summary || "Add infrastructure"
      });
      return { ...names, branchName, pullRequestTitle };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
}

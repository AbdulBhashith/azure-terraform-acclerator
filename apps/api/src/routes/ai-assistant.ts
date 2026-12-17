import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { AppConfig } from "../config/env.js";
import type { AppDb } from "../db/database.js";
import { aiProviderConfigs } from "../db/schema.js";
import { getCatalogModuleByKey } from "../services/catalog/catalog-service.js";
import { recordAuditLog } from "../services/security/audit.js";
import { decryptSecret, encryptSecret } from "../services/security/crypto.js";
import { requireRole, type AuthSession } from "../services/security/rbac.js";

const saveAiConfigSchema = z.object({
  provider: z.enum(["azure_openai", "openai", "anthropic", "gemini"]),
  model: z.string().trim().min(2),
  endpoint: z.string().trim().optional(),
  apiKey: z.string().trim().min(8)
});

const assistSchema = z.object({
  catalogKey: z.string().trim().min(1),
  prompt: z.string().trim().min(3),
  environment: z.string().default("dev"),
  region: z.string().default("asia")
});

export function registerAiAssistantRoutes(
  app: FastifyInstance,
  db: AppDb,
  config: AppConfig
): void {
  app.get("/api/ai-assistant/config", async () => {
    const row = await db
      .select()
      .from(aiProviderConfigs)
      .orderBy(desc(aiProviderConfigs.updatedAt))
      .get();
    if (!row) {
      return { configured: false, config: null };
    }
    return {
      configured: true,
      config: {
        id: row.id,
        provider: row.provider,
        model: row.model,
        endpoint: row.endpoint,
        updatedAt: row.updatedAt
      }
    };
  });

  app.post(
    "/api/ai-assistant/config",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const parsed = saveAiConfigSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid AI config" });
      }
      if (parsed.data.provider === "azure_openai" && !parsed.data.endpoint) {
        return reply.code(400).send({ error: "Azure OpenAI requires an endpoint URL." });
      }

      const now = new Date().toISOString();
      const encryptedApiKey = encryptSecret(parsed.data.apiKey, config.resolvedEncryptionKey);
      const id = crypto.randomUUID();

      await db.delete(aiProviderConfigs);
      await db.insert(aiProviderConfigs).values({
        id,
        provider: parsed.data.provider,
        model: parsed.data.model,
        endpoint: parsed.data.endpoint ?? null,
        encryptedApiKey,
        createdBy: session.email,
        createdAt: now,
        updatedAt: now
      });

      await recordAuditLog(db, {
        session,
        action: "ai_assistant.config.save",
        targetType: "ai_provider",
        targetId: parsed.data.provider,
        outcome: "success",
        details: { provider: parsed.data.provider, model: parsed.data.model },
        request
      });

      return reply.code(201).send({
        configured: true,
        config: {
          id,
          provider: parsed.data.provider,
          model: parsed.data.model,
          endpoint: parsed.data.endpoint ?? null,
          updatedAt: now
        }
      });
    }
  );

  app.delete(
    "/api/ai-assistant/config",
    { preHandler: requireRole("platform_engineer") },
    async (request, reply) => {
      const session = (request as typeof request & { authSession?: AuthSession }).authSession!;
      const existing = await db.select({ id: aiProviderConfigs.id }).from(aiProviderConfigs).get();
      if (existing) {
        await db.delete(aiProviderConfigs).where(eq(aiProviderConfigs.id, existing.id));
      }
      await recordAuditLog(db, {
        session,
        action: "ai_assistant.config.delete",
        targetType: "ai_provider",
        targetId: existing?.id ?? "none",
        outcome: "success",
        request
      });
      return reply.code(200).send({ ok: true });
    }
  );

  app.post(
    "/api/ai-assistant/suggest",
    { preHandler: requireRole("developer") },
    async (request, reply) => {
      const parsed = assistSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid prompt" });
      }
      const cfg = await db
        .select()
        .from(aiProviderConfigs)
        .orderBy(desc(aiProviderConfigs.updatedAt))
        .get();
      if (!cfg) {
        return {
          aiEnabled: false,
          suggestions: null,
          message:
            "No AI API key is configured. Standard AVM Terraform generation works deterministically without an AI key; add an optional AI key in the Setup Wizard to enable AI-assisted recommendations."
        };
      }

      const mod = await getCatalogModuleByKey(db, parsed.data.catalogKey);
      if (!mod) {
        return reply.code(404).send({ error: `Catalog module '${parsed.data.catalogKey}' not found` });
      }

      const apiKey = decryptSecret(cfg.encryptedApiKey, config.resolvedEncryptionKey);
      const sysPrompt = `You are an Azure Terraform AVM architect. Return ONLY a JSON object with keys "properties" (matching the allowed schema keys) and "rationale" (string). Allowed fields: ${JSON.stringify(
        mod.inputsSchema.map((f) => ({ name: f.name, type: f.type, options: f.options }))
      )}.`;
      const userPrompt = `Resource: ${mod.resourceName} (${mod.avmSource} v${mod.pinnedVersion}), Region: ${parsed.data.region}, Env: ${parsed.data.environment}. Goal: ${parsed.data.prompt}`;

      try {
        let rawText = "";
        if (cfg.provider === "openai" || cfg.provider === "azure_openai") {
          const url =
            cfg.provider === "azure_openai"
              ? `${cfg.endpoint!.replace(/\/+$/, "")}/openai/deployments/${encodeURIComponent(
                  cfg.model
                )}/chat/completions?api-version=2024-10-21`
              : `${(cfg.endpoint || "https://api.openai.com/v1").replace(/\/+$/, "")}/chat/completions`;
          const headers: Record<string, string> = { "Content-Type": "application/json" };
          if (cfg.provider === "azure_openai") {
            headers["api-key"] = apiKey;
          } else {
            headers["Authorization"] = `Bearer ${apiKey}`;
          }
          const res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify({
              model: cfg.model,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: sysPrompt },
                { role: "user", content: userPrompt }
              ]
            })
          });
          if (!res.ok) throw new Error(`AI provider returned HTTP ${res.status}`);
          const json = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          rawText = json.choices?.[0]?.message?.content ?? "{}";
        } else if (cfg.provider === "anthropic") {
          const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "x-api-key": apiKey,
              "anthropic-version": "2023-06-01",
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: cfg.model,
              max_tokens: 800,
              system: sysPrompt,
              messages: [{ role: "user", content: userPrompt }]
            })
          });
          if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}`);
          const json = (await res.json()) as { content?: Array<{ text?: string }> };
          rawText = json.content?.[0]?.text ?? "{}";
        } else {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            cfg.model
          )}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${sysPrompt}\n${userPrompt}` }] }],
              generationConfig: { responseMimeType: "application/json" }
            })
          });
          if (!res.ok) throw new Error(`Gemini returned HTTP ${res.status}`);
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
        }

        const parsedSuggestion = JSON.parse(rawText) as {
          properties?: Record<string, unknown>;
          rationale?: string;
        };
        return {
          aiEnabled: true,
          suggestions: parsedSuggestion.properties ?? {},
          rationale: parsedSuggestion.rationale ?? "AI suggestions generated."
        };
      } catch (err) {
        return reply.code(502).send({ error: `AI suggestion failed: ${(err as Error).message}` });
      }
    }
  );
}

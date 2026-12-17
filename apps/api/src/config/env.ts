import { z } from "zod";
import crypto from "node:crypto";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default("127.0.0.1"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  DB_DIALECT: z.enum(["sqlite", "postgres"]).default("sqlite"),
  SQLITE_PATH: z.string().default("./data/tfai.sqlite"),
  DATABASE_URL: z.string().optional(),
  TFAI_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  TFAI_SESSION_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_REDIRECT_URI: z.string().default("http://localhost:4000/api/git/oauth/github/callback"),
  ADO_TENANT_ID: z.string().optional(),
  ADO_CLIENT_ID: z.string().optional(),
  ADO_CLIENT_SECRET: z.string().optional(),
  ADO_REDIRECT_URI: z.string().default("http://localhost:4000/api/git/oauth/ado/callback"),
  TERRAFORM_BIN: z.string().default("terraform"),
  HCL_ENGINE_BIN: z.string().optional(),
  TF_PLUGIN_CACHE_DIR: z.string().optional()
});

export type AppConfig = z.infer<typeof envSchema> & {
  resolvedEncryptionKey: Buffer;
  resolvedSessionSecret: string;
  usingEphemeralDevSecrets: boolean;
};

const DEV_FALLBACK_KEY = crypto.createHash("sha256").update("tfai-dev-local-only-key").digest();
const DEV_FALLBACK_SESSION = "tfai-dev-session-secret-not-for-production-use";

export function loadConfig(rawEnv: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(rawEnv);
  const rawKey = parsed.TFAI_TOKEN_ENCRYPTION_KEY?.trim();
  const rawSession = parsed.TFAI_SESSION_SECRET?.trim();

  const isPlaceholderKey =
    !rawKey || /^0+$/.test(rawKey) || rawKey.includes("replace-with");
  const isPlaceholderSession =
    !rawSession || rawSession.length < 32 || rawSession.includes("replace-with");

  if (parsed.NODE_ENV === "production" && (isPlaceholderKey || isPlaceholderSession)) {
    throw new Error(
      "Production mode requires explicit non-placeholder TFAI_TOKEN_ENCRYPTION_KEY (32 bytes hex/base64) and TFAI_SESSION_SECRET (>= 32 chars)."
    );
  }

  let resolvedEncryptionKey: Buffer;
  if (!isPlaceholderKey && rawKey) {
    if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
      resolvedEncryptionKey = Buffer.from(rawKey, "hex");
    } else {
      const b64 = Buffer.from(rawKey, "base64");
      if (b64.length !== 32) {
        throw new Error("TFAI_TOKEN_ENCRYPTION_KEY must be 64 hex chars or 32-byte base64.");
      }
      resolvedEncryptionKey = b64;
    }
  } else {
    resolvedEncryptionKey = DEV_FALLBACK_KEY;
  }

  return {
    ...parsed,
    resolvedEncryptionKey,
    resolvedSessionSecret: !isPlaceholderSession && rawSession ? rawSession : DEV_FALLBACK_SESSION,
    usingEphemeralDevSecrets: isPlaceholderKey || isPlaceholderSession
  };
}

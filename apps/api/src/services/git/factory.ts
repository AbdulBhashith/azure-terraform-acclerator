import type { GitAuthMethod, GitProviderType } from "@tfai/shared";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../../config/env.js";
import type { AppDb } from "../../db/database.js";
import { gitConnections } from "../../db/schema.js";
import { decryptSecret } from "../security/crypto.js";
import { AzureDevOpsAdapter } from "./ado-adapter.js";
import { GiteaAdapter } from "./gitea-adapter.js";
import { GitHubAdapter } from "./github-adapter.js";
import { GitProviderError, type GitProviderAdapter } from "./types.js";

export function createAdapterFromParams(params: {
  provider: GitProviderType;
  authMethod: GitAuthMethod;
  token: string;
  organization: string;
  baseUrl: string;
}): GitProviderAdapter {
  if (params.provider === "github") {
    return new GitHubAdapter({
      token: params.token,
      baseUrl: params.baseUrl,
      authMethod: params.authMethod
    });
  }
  if (params.provider === "gitea") {
    return new GiteaAdapter({
      token: params.token,
      baseUrl: params.baseUrl,
      authMethod: params.authMethod
    });
  }
  return new AzureDevOpsAdapter({
    token: params.token,
    organization: params.organization,
    baseUrl: params.baseUrl,
    authMethod: params.authMethod
  });
}

export async function resolveGitAdapter(
  db: AppDb,
  config: AppConfig,
  connectionId: string
): Promise<{
  adapter: GitProviderAdapter;
  connection: typeof gitConnections.$inferSelect;
}> {
  const connection = await db
    .select()
    .from(gitConnections)
    .where(eq(gitConnections.id, connectionId))
    .get();
  if (!connection) {
    throw new GitProviderError("platform", `Git connection '${connectionId}' not found`, 404);
  }
  const token = decryptSecret(connection.encryptedTokenPayload, config.resolvedEncryptionKey);
  const adapter = createAdapterFromParams({
    provider: connection.provider as GitProviderType,
    authMethod: connection.authMethod as GitAuthMethod,
    token,
    organization: connection.organization,
    baseUrl: connection.baseUrl
  });
  return { adapter, connection };
}

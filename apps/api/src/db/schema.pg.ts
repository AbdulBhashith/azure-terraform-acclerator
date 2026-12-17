import { boolean, integer, pgTable, text } from "drizzle-orm/pg-core";

export const usersPg = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  role: text("role").notNull().default("developer"),
  createdAt: text("created_at").notNull()
});

export const auditLogsPg = pgTable("audit_logs", {
  id: text("id").primaryKey(),
  actorEmail: text("actor_email").notNull(),
  actorRole: text("actor_role").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  outcome: text("outcome").notNull(),
  detailsJson: text("details_json").notNull(),
  ipAddress: text("ip_address"),
  createdAt: text("created_at").notNull()
});

export const gitConnectionsPg = pgTable("git_connections", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  authMethod: text("auth_method").notNull(),
  organization: text("organization").notNull(),
  project: text("project"),
  baseUrl: text("base_url").notNull(),
  encryptedTokenPayload: text("encrypted_token_payload").notNull(),
  scopesJson: text("scopes_json").notNull(),
  status: text("status").notNull().default("connected"),
  lastValidatedAt: text("last_validated_at"),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export const azureConnectionsPg = pgTable("azure_connections", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  subscriptionId: text("subscription_id").notNull(),
  subscriptionName: text("subscription_name").notNull(),
  authMode: text("auth_mode").notNull(),
  serviceConnectionName: text("service_connection_name"),
  backendResourceGroup: text("backend_resource_group"),
  backendStorageAccount: text("backend_storage_account"),
  backendContainerName: text("backend_container_name"),
  status: text("status").notNull().default("unverified"),
  createdAt: text("created_at").notNull()
});

export const environmentsPg = pgTable("environments", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  displayName: text("display_name").notNull(),
  requiresApproval: boolean("requires_approval").notNull().default(false),
  isLockedApproval: boolean("is_locked_approval").notNull().default(false),
  protectedBranchOnly: boolean("protected_branch_only").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(100),
  createdAt: text("created_at").notNull()
});

export const landingZoneRepositoriesPg = pgTable("landing_zone_repositories", {
  id: text("id").primaryKey(),
  gitConnectionId: text("git_connection_id").notNull(),
  hierarchyLevel: text("hierarchy_level").notNull(),
  workloadKind: text("workload_kind"),
  repoName: text("repo_name").notNull().unique(),
  remoteRepoId: text("remote_repo_id"),
  defaultBranch: text("default_branch").notNull().default("main"),
  region: text("region").notNull(),
  pipelineName: text("pipeline_name"),
  initializedAt: text("initialized_at"),
  createdAt: text("created_at").notNull()
});

export const workflowStatePg = pgTable("workflow_state", {
  id: text("id").primaryKey(),
  gitConnected: boolean("git_connected").notNull().default(false),
  subscriptionConfigured: boolean("subscription_configured").notNull().default(false),
  avmSynced: boolean("avm_synced").notNull().default(false),
  level0CompletedAt: text("level0_completed_at"),
  level1CompletedAt: text("level1_completed_at"),
  level2CompletedAt: text("level2_completed_at"),
  level3CompletedAt: text("level3_completed_at"),
  selectedLevel2RegionsJson: text("selected_level2_regions_json").notNull().default('["asia"]'),
  updatedAt: text("updated_at").notNull()
});

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  role: text("role").notNull().default("developer"),
  createdAt: text("created_at").notNull()
});

export const auditLogs = sqliteTable("audit_logs", {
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

export const gitConnections = sqliteTable("git_connections", {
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

export const azureConnections = sqliteTable("azure_connections", {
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

export const environments = sqliteTable("environments", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  displayName: text("display_name").notNull(),
  requiresApproval: integer("requires_approval", { mode: "boolean" }).notNull().default(false),
  isLockedApproval: integer("is_locked_approval", { mode: "boolean" }).notNull().default(false),
  protectedBranchOnly: integer("protected_branch_only", { mode: "boolean" }).notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(100),
  createdAt: text("created_at").notNull()
});

export const landingZoneRepositories = sqliteTable("landing_zone_repositories", {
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

export const avmModules = sqliteTable("avm_modules", {
  id: text("id").primaryKey(),
  catalogKey: text("catalog_key").notNull().unique(),
  resourceName: text("resource_name").notNull(),
  category: text("category").notNull(),
  avmSource: text("avm_source").notNull(),
  pinnedVersion: text("pinned_version").notNull(),
  enterpriseWrapperPath: text("enterprise_wrapper_path").notNull(),
  isAiLzReference: integer("is_ai_lz_reference", { mode: "boolean" }).notNull().default(false),
  upstreamRepo: text("upstream_repo"),
  upstreamRef: text("upstream_ref"),
  license: text("license").notNull().default("MIT"),
  inputsSchemaJson: text("inputs_schema_json").notNull(),
  enterpriseDefaultsJson: text("enterprise_defaults_json").notNull(),
  securityControlsJson: text("security_controls_json").notNull(),
  outputsJson: text("outputs_json").notNull(),
  dependenciesJson: text("dependencies_json").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull()
});

export const workloads = sqliteTable("workloads", {
  id: text("id").primaryKey(),
  repositoryId: text("repository_id").notNull(),
  name: text("name").notNull(),
  workloadType: text("workload_type").notNull(),
  region: text("region").notNull(),
  aiGatewayRepoId: text("ai_gateway_repo_id"),
  failoverGatewayRepoId: text("failover_gateway_repo_id"),
  architecturePattern: text("architecture_pattern").notNull(),
  createdAt: text("created_at").notNull()
});

export const workloadEnvironments = sqliteTable("workload_environments", {
  id: text("id").primaryKey(),
  workloadId: text("workload_id").notNull(),
  environmentCode: text("environment_code").notNull(),
  azureConnectionId: text("azure_connection_id"),
  variableGroupName: text("variable_group_name").notNull(),
  secureFileName: text("secure_file_name"),
  stateKey: text("state_key").notNull(),
  folderCreated: integer("folder_created", { mode: "boolean" }).notNull().default(false),
  lastValidatedAt: text("last_validated_at"),
  createdAt: text("created_at").notNull()
});

export const generatedChangesets = sqliteTable("generated_changesets", {
  id: text("id").primaryKey(),
  repositoryId: text("repository_id").notNull(),
  workloadId: text("workload_id"),
  environmentCode: text("environment_code"),
  resourceCatalogKey: text("resource_catalog_key").notNull(),
  branchName: text("branch_name").notNull(),
  commitStrategy: text("commit_strategy").notNull(),
  diffSummaryJson: text("diff_summary_json").notNull(),
  validationReportJson: text("validation_report_json").notNull(),
  rollbackSnapshotJson: text("rollback_snapshot_json").notNull(),
  status: text("status").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull()
});

export const pullRequests = sqliteTable("pull_requests", {
  id: text("id").primaryKey(),
  changesetId: text("changeset_id").notNull(),
  repositoryId: text("repository_id").notNull(),
  providerPrId: text("provider_pr_id").notNull(),
  prNumber: integer("pr_number").notNull(),
  title: text("title").notNull(),
  sourceBranch: text("source_branch").notNull(),
  targetBranch: text("target_branch").notNull(),
  prUrl: text("pr_url").notNull(),
  status: text("status").notNull(),
  lastSyncedAt: text("last_synced_at").notNull()
});

export const deployments = sqliteTable("deployments", {
  id: text("id").primaryKey(),
  workloadEnvId: text("workload_env_id").notNull(),
  pullRequestId: text("pull_request_id"),
  pipelineName: text("pipeline_name").notNull(),
  providerRunId: text("provider_run_id"),
  runUrl: text("run_url"),
  environmentCode: text("environment_code").notNull(),
  stateKey: text("state_key").notNull(),
  status: text("status").notNull(),
  planSummaryJson: text("plan_summary_json"),
  triggeredBy: text("triggered_by").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at")
});

export const bootstrapRuns = sqliteTable("bootstrap_runs", {
  id: text("id").primaryKey(),
  azureConnectionId: text("azure_connection_id"),
  gitConnectionId: text("git_connection_id"),
  stage: text("stage").notNull(),
  status: text("status").notNull(),
  logsJson: text("logs_json").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at")
});

export const aiProviderConfigs = sqliteTable("ai_provider_configs", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  endpoint: text("endpoint"),
  encryptedApiKey: text("encrypted_api_key").notNull(),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export const workflowState = sqliteTable("workflow_state", {
  id: text("id").primaryKey(),
  gitConnected: integer("git_connected", { mode: "boolean" }).notNull().default(false),
  subscriptionConfigured: integer("subscription_configured", { mode: "boolean" }).notNull().default(false),
  avmSynced: integer("avm_synced", { mode: "boolean" }).notNull().default(false),
  level0CompletedAt: text("level0_completed_at"),
  level1CompletedAt: text("level1_completed_at"),
  level2CompletedAt: text("level2_completed_at"),
  level3CompletedAt: text("level3_completed_at"),
  selectedLevel2RegionsJson: text("selected_level2_regions_json").notNull().default('["asia"]'),
  updatedAt: text("updated_at").notNull()
});

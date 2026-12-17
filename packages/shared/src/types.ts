export type CloudProvider = "azure";

export type GitProviderType = "github" | "azure_devops" | "gitea";

export type GitAuthMethod = "github_app" | "oauth" | "ado_oauth" | "pat_encrypted";

export type AzureAuthMode = "wif_oidc" | "managed_identity" | "service_connection";

export type UserRole = "admin" | "platform_engineer" | "developer" | "reviewer" | "viewer";

export type EnterpriseRegion = "global" | "americas" | "asia" | "australia";

export type RegionalZone = "americas" | "asia" | "australia";

export type HierarchyLevel =
  | "shared"
  | "level0"
  | "level1"
  | "level2"
  | "platform_ai_gateway"
  | "level3";

export type Level3WorkloadKind = "app" | "ai-agent" | "ai-ml" | "ai-rag";

export type ArchitecturePattern =
  | "enterprise_avm"
  | "agent_lz_ailz_integrated"
  | "agent_lz_standalone"
  | "aiml_ptn"
  | "ai_gateway_stacks";

export type DefaultEnvironmentCode = "dev" | "uat" | "prd";

export interface EnvironmentConfig {
  id: string;
  code: string;
  displayName: string;
  requiresApproval: boolean;
  isLockedApproval: boolean;
  protectedBranchOnly: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface GitConnectionSummary {
  id: string;
  provider: GitProviderType;
  authMethod: GitAuthMethod;
  organization: string;
  project: string | null;
  baseUrl: string;
  scopes: string[];
  status: "connected" | "error" | "pending";
  lastValidatedAt: string | null;
  createdAt: string;
}

export interface AzureConnectionSummary {
  id: string;
  tenantId: string;
  subscriptionId: string;
  subscriptionName: string;
  authMode: AzureAuthMode;
  serviceConnectionName: string | null;
  backendResourceGroup: string | null;
  backendStorageAccount: string | null;
  backendContainerName: string | null;
  status: "connected" | "unverified" | "error";
  createdAt: string;
}

export interface LandingZoneRepoSummary {
  id: string;
  gitConnectionId: string;
  hierarchyLevel: HierarchyLevel;
  workloadKind: Level3WorkloadKind | null;
  repoName: string;
  remoteRepoId: string | null;
  defaultBranch: string;
  region: EnterpriseRegion;
  pipelineName: string | null;
  initializedAt: string | null;
  createdAt: string;
}

export interface DashboardSummary {
  gitConnections: GitConnectionSummary[];
  azureConnections: AzureConnectionSummary[];
  repositories: LandingZoneRepoSummary[];
  environments: EnvironmentConfig[];
  metrics: {
    totalRepositories: number;
    pendingPullRequests: number;
    recentDeployments: number;
    validatedConfigurations: number;
    aiGatewaysCount: number;
    aiWorkloadsCount: number;
  };
  recentAuditLogs: AuditLogEntry[];
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  outcome: "success" | "denied" | "error";
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ToolchainStatus {
  nodeVersion: string;
  git: { available: boolean; version: string | null };
  go: { available: boolean; version: string | null };
  terraform: { available: boolean; version: string | null; archWarning: string | null };
  azCli: { available: boolean; version: string | null; authenticated: boolean };
  hclEngine: { built: boolean; path: string | null };
}

export type WorkflowStageKey = "setup" | "level0" | "level1" | "level2" | "level3";

export interface WorkflowStageStatus {
  key: WorkflowStageKey;
  title: string;
  completed: boolean;
  unlocked: boolean;
  completedAt: string | null;
  summary: string;
}

export interface WorkflowProgressState {
  currentStage: WorkflowStageKey;
  gitConnected: boolean;
  subscriptionConfigured: boolean;
  avmSynced: boolean;
  selectedLevel2Regions: RegionalZone[];
  stages: WorkflowStageStatus[];
}

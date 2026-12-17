import type {
  AuditLogEntry,
  AvmModuleCatalogEntry,
  AzureConnectionSummary,
  DashboardSummary,
  EnvironmentConfig,
  GenerateBatchTerraformRequest,
  GenerateTerraformRequest,
  GitAuthMethod,
  GitBranchInfo,
  GitCommitSummary,
  GitConnectionSummary,
  GitConnectionValidationResult,
  GitOrgInfo,
  GitProjectInfo,
  GitProviderType,
  GitRepoInfo,
  GitTreeEntry,
  RegionalZone,
  TerraformGenerationPreview,
  ToolchainStatus,
  UserRole,
  WorkflowProgressState,
  WorkflowStageKey
} from "@tfai/shared";

export interface PullRequestRecord {
  id: string;
  changesetId: string;
  repositoryId: string;
  providerPrId: string;
  prNumber: number;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  prUrl: string;
  status: string;
  lastSyncedAt: string;
}

export interface SessionInfo {
  authenticated: boolean;
  user: {
    userId: string;
    email: string;
    displayName: string;
    role: UserRole;
  } | null;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const hasBody = init?.body !== undefined;
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {})
    }
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  getSession: () => apiRequest<SessionInfo>("/api/auth/session"),
  createSession: (payload: { email: string; displayName: string; role: UserRole }) =>
    apiRequest<SessionInfo>("/api/auth/session", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  clearSession: () => apiRequest<{ ok: boolean }>("/api/auth/session", { method: "DELETE" }),
  getDashboard: () => apiRequest<DashboardSummary>("/api/dashboard"),
  getToolchainHealth: () => apiRequest<ToolchainStatus>("/api/system/health"),
  listEnvironments: () => apiRequest<{ environments: EnvironmentConfig[] }>("/api/environments"),
  createEnvironment: (payload: {
    code: string;
    displayName: string;
    requiresApproval: boolean;
    protectedBranchOnly: boolean;
  }) =>
    apiRequest<{ environment: EnvironmentConfig }>("/api/environments", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateEnvironmentApproval: (code: string, requiresApproval: boolean) =>
    apiRequest<{ environment: EnvironmentConfig }>(`/api/environments/${encodeURIComponent(code)}`, {
      method: "PATCH",
      body: JSON.stringify({ requiresApproval })
    }),
  listAuditLogs: () => apiRequest<{ logs: AuditLogEntry[] }>("/api/audit-logs"),
  listGitConnections: () => apiRequest<{ connections: GitConnectionSummary[] }>("/api/git/connections"),
  getGitAuthCapabilities: () =>
    apiRequest<{ githubOAuthConfigured: boolean; adoOAuthConfigured: boolean }>(
      "/api/git/auth-capabilities"
    ),
  startGitOAuth: (provider: GitProviderType, org?: string) =>
    apiRequest<{ authorizeUrl: string }>(
      `/api/git/oauth/${provider}/start${org ? `?org=${encodeURIComponent(org)}` : ""}`
    ),
  connectGit: (payload: {
    provider: GitProviderType;
    authMethod: GitAuthMethod;
    organization?: string;
    project?: string;
    baseUrl?: string;
    token: string;
  }) =>
    apiRequest<{
      connection: GitConnectionSummary;
      validation: GitConnectionValidationResult;
      discoveredOrganizations?: GitOrgInfo[];
      discoveredProjects?: GitProjectInfo[];
    }>("/api/git/connections", { method: "POST", body: JSON.stringify(payload) }),
  updateGitConnection: (id: string, payload: { organization?: string; project?: string | null }) =>
    apiRequest<{ connection: GitConnectionSummary }>(`/api/git/connections/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    }),
  validateGitConnection: (id: string) =>
    apiRequest<{ validation: GitConnectionValidationResult }>(`/api/git/connections/${id}/validate`, {
      method: "POST"
    }),
  deleteGitConnection: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/git/connections/${id}`, { method: "DELETE" }),
  listGitOrgs: (id: string) => apiRequest<{ organizations: GitOrgInfo[] }>(`/api/git/connections/${id}/orgs`),
  listGitProjects: (id: string, org: string) =>
    apiRequest<{ projects: GitProjectInfo[] }>(
      `/api/git/connections/${id}/projects?org=${encodeURIComponent(org)}`
    ),
  listGitRepos: (id: string, org: string, project?: string) =>
    apiRequest<{ repositories: GitRepoInfo[] }>(
      `/api/git/connections/${id}/repos?org=${encodeURIComponent(org)}${
        project ? `&project=${encodeURIComponent(project)}` : ""
      }`
    ),
  createGitRepo: (
    id: string,
    payload: {
      organization: string;
      project?: string;
      name: string;
      description?: string;
      enforceEnterpriseNaming?: boolean;
      hierarchyLevel?: string;
      region?: string;
    }
  ) =>
    apiRequest<{ repository: GitRepoInfo }>(`/api/git/connections/${id}/repos`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  listGitBranches: (id: string, repo: string, org: string, project?: string) =>
    apiRequest<{ branches: GitBranchInfo[] }>(
      `/api/git/connections/${id}/repos/${encodeURIComponent(repo)}/branches?org=${encodeURIComponent(
        org
      )}${project ? `&project=${encodeURIComponent(project)}` : ""}`
    ),
  getGitTree: (id: string, repo: string, branch: string, org: string, project?: string) =>
    apiRequest<{ entries: GitTreeEntry[] }>(
      `/api/git/connections/${id}/repos/${encodeURIComponent(repo)}/tree?branch=${encodeURIComponent(
        branch
      )}&org=${encodeURIComponent(org)}${project ? `&project=${encodeURIComponent(project)}` : ""}`
    ),
  getGitCommits: (id: string, repo: string, branch: string, org: string, project?: string) =>
    apiRequest<{ commits: GitCommitSummary[] }>(
      `/api/git/connections/${id}/repos/${encodeURIComponent(
        repo
      )}/commits?branch=${encodeURIComponent(branch)}&org=${encodeURIComponent(org)}${
        project ? `&project=${encodeURIComponent(project)}` : ""
      }`
    ),
  createGitBranch: (
    id: string,
    repo: string,
    payload: { organization: string; project?: string; fromBranch: string; newBranch: string }
  ) =>
    apiRequest<{ branch: GitBranchInfo }>(
      `/api/git/connections/${id}/repos/${encodeURIComponent(repo)}/branches`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  createPullRequest: (
    id: string,
    repo: string,
    payload: {
      organization: string;
      project?: string;
      title: string;
      description?: string;
      sourceBranch: string;
      targetBranch: string;
    }
  ) =>
    apiRequest<{ id: string; pullRequest: PullRequestRecord }>(
      `/api/git/connections/${id}/repos/${encodeURIComponent(repo)}/pull-requests`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  listPullRequests: () => apiRequest<{ pullRequests: PullRequestRecord[] }>("/api/git/pull-requests"),
  syncPullRequest: (
    id: string,
    payload: { connectionId?: string; organization?: string; project?: string; repository?: string }
  ) =>
    apiRequest<{ pullRequest: PullRequestRecord }>(`/api/git/pull-requests/${id}/sync`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  listCatalogModules: (params?: { category?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.search) qs.set("search", params.search);
    const q = qs.toString();
    return apiRequest<{ modules: AvmModuleCatalogEntry[] }>(`/api/catalog/modules${q ? `?${q}` : ""}`);
  },
  getCatalogPolicies: () => apiRequest<{ guardrails: Record<string, unknown> }>("/api/catalog/policies"),
  syncOfficialAvmCatalog: (payload: { consentAccepted: boolean; refreshFromUpstream?: boolean }) =>
    apiRequest<{
      syncedCount: number;
      resourcesCount: number;
      patternsCount: number;
      utilitiesCount: number;
      source: string;
    }>("/api/avm/sync", { method: "POST", body: JSON.stringify(payload) }),
  previewTerraform: (
    payload: GenerateTerraformRequest & {
      organization?: string;
      project?: string;
      runTerraformValidate?: boolean;
    }
  ) =>
    apiRequest<TerraformGenerationPreview>("/api/terraform/preview", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  previewBatchTerraform: (
    payload: GenerateBatchTerraformRequest & {
      organization?: string;
      project?: string;
      runTerraformValidate?: boolean;
    }
  ) =>
    apiRequest<TerraformGenerationPreview>("/api/terraform/preview-batch", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  commitChangeset: (
    changesetId: string,
    payload: {
      gitConnectionId: string;
      organization: string;
      project?: string;
      repositoryName: string;
      baseBranch: string;
      targetBranch?: string;
      strategy: "pr" | "direct_dev";
      autoCreateRepo?: boolean;
      prTitle?: string;
    }
  ) =>
    apiRequest<{ commitSha: string; branch: string; pullRequest: unknown }>(
      `/api/terraform/changesets/${changesetId}/commit`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
  getDiscoveredResources: () =>
    apiRequest<{
      resourceGroups: Array<{ name: string; source: string; location: string }>;
      vnets: string[];
      subnets: string[];
      nsgs: string[];
      nics: string[];
      publicIps: string[];
      flociReachable: boolean;
    }>("/api/terraform/discovered-resources"),
  getLandingZoneHierarchy: () =>
    apiRequest<{
      blueprints: Array<{
        key: string;
        hierarchyLevel: string;
        repoName: string;
        region: string;
        pipelineName: string;
        variableGroupName: string | null;
        stateKey: string | null;
        purpose: string;
        initialized: boolean;
      }>;
      repositories: Array<{
        id: string;
        repoName: string;
        hierarchyLevel: string;
        region: string;
        pipelineName: string | null;
      }>;
      workloads: Array<{
        id: string;
        name: string;
        workloadType: string;
        region: string;
        architecturePattern: string;
        environments: Array<{
          id: string;
          environmentCode: string;
          variableGroupName: string;
          stateKey: string;
        }>;
      }>;
    }>("/api/landing-zones/hierarchy"),
  provisionBlueprintRepo: (payload: {
    gitConnectionId: string;
    blueprintKey: string;
    organization?: string;
    project?: string;
    createPullRequest?: boolean;
  }) =>
    apiRequest<{ repository: GitRepoInfo; changedFilesCount: number }>(
      "/api/landing-zones/repositories/provision",
      { method: "POST", body: JSON.stringify(payload) }
    ),
  provisionBatchRepos: (payload: {
    gitConnectionId: string;
    blueprintKeys: string[];
    organization?: string;
    project?: string;
    createPullRequest?: boolean;
    storageAccountName?: string;
    federatedSubject?: string;
    consentMirrorAllAvm?: boolean;
  }) =>
    apiRequest<{
      results: Array<{
        blueprintKey: string;
        repoName: string;
        hierarchyLevel: string;
        status: "created" | "synced" | "failed";
        changedFilesCount: number;
        repoUrl?: string;
        commitSha?: string;
        pullRequestUrl?: string;
        error?: string;
      }>;
      succeededCount: number;
      failedCount: number;
    }>("/api/landing-zones/repositories/provision-batch", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  previewPipelineYaml: (payload: {
    level: string;
    region: string;
    workloadKind?: string;
    application?: string;
    environments: string[];
  }) =>
    apiRequest<{
      yamlContent: string;
      pipelineName: string;
      environmentMappings: Record<
        string,
        { variableGroupName: string; stateKey: string; approvalProtected: boolean }
      >;
    }>("/api/pipelines/preview", { method: "POST", body: JSON.stringify(payload) }),
  triggerPipeline: (payload: {
    gitConnectionId: string;
    organization?: string;
    project?: string;
    repositoryId: string;
    repositoryName: string;
    level: string;
    region: string;
    workloadKind?: string;
    application?: string;
    environment: string;
    branch: string;
  }) =>
    apiRequest<{
      deploymentId: string;
      pipelineName: string;
      variableGroupName: string;
      stateKey: string;
      requiresApproval: boolean;
      run: { runId: string; state: string; url: string };
    }>("/api/pipelines/trigger", { method: "POST", body: JSON.stringify(payload) }),
  listDeployments: () =>
    apiRequest<{
      deployments: Array<{
        id: string;
        pipelineName: string;
        environmentCode: string;
        stateKey: string;
        status: string;
        triggeredBy: string;
        startedAt: string;
        runUrl: string | null;
      }>;
    }>("/api/pipelines/deployments"),
  getDeploymentLogs: (deploymentId: string, gitConnectionId: string) =>
    apiRequest<{
      runStatus: { state: string; result: string | null };
      timeline: Array<{ id: string; name: string; state: string; result: string | null }>;
      logs: Array<{ stageName: string; text: string }>;
    }>(
      `/api/pipelines/deployments/${deploymentId}/logs?gitConnectionId=${encodeURIComponent(
        gitConnectionId
      )}`
    ),
  getAiBaselines: () =>
    apiRequest<{
      baselines: Array<Record<string, unknown>>;
      approvedModelsByRegion: Record<string, string[]>;
      deployedGateways: Array<{ id: string; repoName: string; region: string; pipelineName: string }>;
    }>("/api/ai-lz/baselines"),
  previewAiGateway: (payload: Record<string, unknown>) =>
    apiRequest<{
      derivedNames: { repositoryName: string; stateKey: string; pipelineName: string };
      mergeResult: { mergedFiles: Record<string, string> };
      validation: { valid: boolean; terraformFmtOk: boolean };
    }>("/api/ai-lz/gateway/preview", { method: "POST", body: JSON.stringify(payload) }),
  provisionAiGateway: (payload: Record<string, unknown>) =>
    apiRequest<{ repository: GitRepoInfo; derivedNames: { repositoryName: string } }>(
      "/api/ai-lz/gateway/provision",
      { method: "POST", body: JSON.stringify(payload) }
    ),
  previewAgentLz: (payload: Record<string, unknown>) =>
    apiRequest<{
      derivedNames: { repositoryName: string; stateKey: string; pipelineName: string };
      gatewayValidation: { primaryGatewayRepo: string; checks: Array<{ rule: string; passed: boolean; message: string }> };
      mergeResult: { mergedFiles: Record<string, string> };
      validation: { valid: boolean; terraformFmtOk: boolean };
    }>("/api/ai-lz/agent/preview", { method: "POST", body: JSON.stringify(payload) }),
  previewTraditionalAi: (payload: Record<string, unknown>) =>
    apiRequest<{
      derivedNames: { repositoryName: string; stateKey: string; pipelineName: string };
      mergeResult: { mergedFiles: Record<string, string> };
      validation: { valid: boolean; terraformFmtOk: boolean };
    }>("/api/ai-lz/traditional/preview", { method: "POST", body: JSON.stringify(payload) }),
  getAzureStatus: () =>
    apiRequest<{
      authenticated: boolean;
      account: { id: string; name: string; tenantId: string } | null;
      error?: string;
      connections: AzureConnectionSummary[];
    }>("/api/azure/status"),
  registerAzureConnection: (payload: Record<string, unknown>) =>
    apiRequest<{ connection: AzureConnectionSummary; liveAzureVerified: boolean }>(
      "/api/azure/connections",
      { method: "POST", body: JSON.stringify(payload) }
    ),
  listBootstrapRuns: () =>
    apiRequest<{
      runs: Array<{
        id: string;
        stage: string;
        status: string;
        startedAt: string;
        logs: Array<{ stage: string; timestamp: string; message: string }>;
      }>;
    }>("/api/bootstrap/runs"),
  startBootstrap: (payload: Record<string, unknown>) =>
    apiRequest<{
      runId: string;
      status: string;
      seededRepos: string[];
      logs: Array<{ stage: string; timestamp: string; message: string }>;
    }>("/api/bootstrap/start", { method: "POST", body: JSON.stringify(payload) }),
  getAiAssistantConfig: () =>
    apiRequest<{
      configured: boolean;
      config: {
        id: string;
        provider: "azure_openai" | "openai" | "anthropic" | "gemini";
        model: string;
        endpoint: string | null;
        updatedAt: string;
      } | null;
    }>("/api/ai-assistant/config"),
  saveAiAssistantConfig: (payload: {
    provider: "azure_openai" | "openai" | "anthropic" | "gemini";
    model: string;
    endpoint?: string;
    apiKey: string;
  }) =>
    apiRequest<{ configured: boolean }>("/api/ai-assistant/config", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  deleteAiAssistantConfig: () =>
    apiRequest<{ ok: boolean }>("/api/ai-assistant/config", { method: "DELETE" }),
  suggestWithAi: (payload: {
    catalogKey: string;
    prompt: string;
    environment: string;
    region: string;
  }) =>
    apiRequest<{
      aiEnabled: boolean;
      suggestions: Record<string, unknown> | null;
      rationale?: string;
      message?: string;
    }>("/api/ai-assistant/suggest", { method: "POST", body: JSON.stringify(payload) }),
  getWorkflowState: () =>
    apiRequest<{ progress: WorkflowProgressState }>("/api/workflow/state"),
  completeWorkflowAvmSetup: (payload: {
    gitConnectionId?: string;
    organization?: string;
    project?: string;
    refreshFromUpstream?: boolean;
    provisionSharedRepos?: boolean;
  }) =>
    apiRequest<{
      progress: WorkflowProgressState;
      syncResult: { syncedCount: number; resourcesCount: number; patternsCount: number; utilitiesCount: number; source: string };
      provisionedRepos: Array<{ blueprintKey: string; repository: string; url: string }>;
    }>("/api/workflow/setup/complete-avm", { method: "POST", body: JSON.stringify(payload) }),
  completeWorkflowStage: (
    stage: WorkflowStageKey,
    payload?: {
      gitConnectionId?: string;
      organization?: string;
      project?: string;
      provisionRepos?: boolean;
      storageAccountName?: string;
      federatedSubject?: string;
      regions?: RegionalZone[];
      includeAiGateways?: boolean;
    }
  ) =>
    apiRequest<{
      progress: WorkflowProgressState;
      provisioned: Array<{ blueprintKey: string; repository: string; url: string }>;
    }>(`/api/workflow/stage/${stage}/complete`, {
      method: "POST",
      body: JSON.stringify(payload ?? {})
    }),
  resetWorkflow: () =>
    apiRequest<{ progress: WorkflowProgressState }>("/api/workflow/reset", {
      method: "POST",
      body: JSON.stringify({})
    }),
  getFlociStatus: () =>
    apiRequest<{
      floci: {
        reachable: boolean;
        endpoint: string;
        uiUrl: string;
        version?: string;
        services?: Record<string, string>;
        resourceGroups: Array<{ id: string; name: string; location: string }>;
      };
    }>("/api/pipelines/floci/status"),
  deployToFloci: (payload: {
    changesetId?: string;
    repositoryName?: string;
    resourceGroupName?: string;
    location?: string;
    environment?: string;
    catalogKey?: string;
    application?: string;
  }) =>
    apiRequest<{
      deploymentId: string;
      pipelineName: string;
      resourceGroup: { id: string; name: string; location: string };
      deployedResources: Array<{ catalogKey: string; armId: string; statusCode: number }>;
      stageLogs: Array<{ stageName: string; text: string }>;
      flociUiUrl: string;
    }>("/api/pipelines/floci/deploy", {
      method: "POST",
      body: JSON.stringify(payload)
    })
};

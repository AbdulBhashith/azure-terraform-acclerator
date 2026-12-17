import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  ExternalLink,
  FolderGit2,
  FolderPlus,
  GitBranch,
  KeyRound,
  Layers,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle
} from "lucide-react";
import type { GitAuthMethod, GitProviderType } from "@tfai/shared";
import { api } from "../api/client";

type WizardStep = "git" | "azure" | "ai";

interface BatchRepoResult {
  blueprintKey: string;
  repoName: string;
  hierarchyLevel: string;
  status: "created" | "synced" | "failed";
  changedFilesCount: number;
  repoUrl?: string;
  commitSha?: string;
  pullRequestUrl?: string;
  error?: string;
}

const CORE_KEYS = ["shared-avm", "shared-pipelines", "level0", "level1"];
const HUB_KEYS = ["level2-americas", "level2-asia", "level2-australia"];
const GATEWAY_KEYS = ["ai-gateway-americas", "ai-gateway-asia", "ai-gateway-australia"];

export function OnboardingPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const baseId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const stepParam = searchParams.get("step");
  const initialStep: WizardStep =
    stepParam === "azure" || stepParam === "ai" ? stepParam : "git";

  const [activeStep, setActiveStep] = useState<WizardStep>(initialStep);
  useEffect(() => {
    if (stepParam === "git" || stepParam === "azure" || stepParam === "ai") {
      setActiveStep(stepParam);
    }
  }, [stepParam]);

  const setStep = (s: WizardStep) => {
    setActiveStep(s);
    setSearchParams({ step: s });
  };

  const gitQuery = useQuery({ queryKey: ["git-connections"], queryFn: api.listGitConnections });
  const authCapsQuery = useQuery({
    queryKey: ["git-auth-capabilities"],
    queryFn: api.getGitAuthCapabilities
  });
  const azureQuery = useQuery({ queryKey: ["azure-status"], queryFn: api.getAzureStatus });
  const aiConfigQuery = useQuery({
    queryKey: ["ai-assistant-config"],
    queryFn: api.getAiAssistantConfig
  });
  const hierarchyQuery = useQuery({
    queryKey: ["landing-zone-hierarchy"],
    queryFn: api.getLandingZoneHierarchy
  });
  const runsQuery = useQuery({ queryKey: ["bootstrap-runs"], queryFn: api.listBootstrapRuns });

  const [provider, setProvider] = useState<GitProviderType>("github");
  const [authMethod, setAuthMethod] = useState<GitAuthMethod>("pat_encrypted");
  const [organization, setOrganization] = useState("");
  const [project, setProject] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [showAdvancedGit, setShowAdvancedGit] = useState(false);

  const [selectedConnId, setSelectedConnId] = useState("");
  const [selectedBlueprints, setSelectedBlueprints] = useState<string[]>([
    "shared-avm",
    "shared-pipelines"
  ]);
  const [createPullRequests, setCreatePullRequests] = useState(false);
  const [consentMirrorAllAvm, setConsentMirrorAllAvm] = useState(true);
  const [batchResults, setBatchResults] = useState<BatchRepoResult[] | null>(null);

  const [tenantId, setTenantId] = useState("");
  const [subscriptionId, setSubscriptionId] = useState("");
  const [subscriptionName, setSubscriptionName] = useState("");
  const [storageAccountName, setStorageAccountName] = useState("sttfstateentl0global01");
  const [location, setLocation] = useState("southeastasia");
  const [executeLiveApply, setExecuteLiveApply] = useState(false);

  const [aiProvider, setAiProvider] = useState<"azure_openai" | "openai" | "anthropic" | "gemini">(
    "azure_openai"
  );
  const [aiModel, setAiModel] = useState("gpt-4o");
  const [aiEndpoint, setAiEndpoint] = useState("");
  const [aiApiKey, setAiApiKey] = useState("");

  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const connections = gitQuery.data?.connections ?? [];
  const activeGitConn = connections.find((c) => c.id === selectedConnId) ?? connections[0];
  const az = azureQuery.data;
  const aiCfg = aiConfigQuery.data;
  const blueprints = hierarchyQuery.data?.blueprints ?? [];

  const orgsQuery = useQuery({
    queryKey: ["git-orgs", activeGitConn?.id],
    queryFn: () => api.listGitOrgs(activeGitConn!.id),
    enabled: Boolean(activeGitConn?.id)
  });

  const projectsQuery = useQuery({
    queryKey: ["git-projects", activeGitConn?.id, activeGitConn?.organization],
    queryFn: () => api.listGitProjects(activeGitConn!.id, activeGitConn!.organization),
    enabled: Boolean(activeGitConn?.id && activeGitConn.provider === "azure_devops")
  });

  const oauthAvailable =
    provider === "github"
      ? Boolean(authCapsQuery.data?.githubOAuthConfigured)
      : Boolean(authCapsQuery.data?.adoOAuthConfigured);

  const connectGitMutation = useMutation({
    mutationFn: api.connectGit,
    onSuccess: (res) => {
      setToken("");
      setSelectedConnId(res.connection.id);
      setBanner({
        kind: "ok",
        text: `${res.validation.message} (${res.connection.organization}${
          res.connection.project ? ` / ${res.connection.project}` : ""
        }). Select repositories below and click Setup!`
      });
      void qc.invalidateQueries({ queryKey: ["git-connections"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
    },
    onError: (e: Error) => {
      setToken("");
      setBanner({ kind: "err", text: e.message });
    }
  });

  const updateConnMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { organization?: string; project?: string | null } }) =>
      api.updateGitConnection(id, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["git-connections"] });
      void qc.invalidateQueries({ queryKey: ["git-projects"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const oauthStartMutation = useMutation({
    mutationFn: ({ p, org }: { p: GitProviderType; org?: string }) => api.startGitOAuth(p, org),
    onSuccess: (res) => {
      window.location.href = res.authorizeUrl;
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const batchProvisionMutation = useMutation({
    mutationFn: api.provisionBatchRepos,
    onSuccess: (res) => {
      setBatchResults(res.results);
      setBanner({
        kind: res.failedCount === 0 ? "ok" : "err",
        text:
          res.failedCount === 0
            ? `Successfully set up ${res.succeededCount} repositories in your ${activeGitConn?.provider} account.`
            : `Set up ${res.succeededCount} repositories (${res.failedCount} failed — see per-repository details below).`
      });
      void qc.invalidateQueries({ queryKey: ["landing-zone-hierarchy"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const setupAvmMutation = useMutation({
    mutationFn: api.completeWorkflowAvmSetup,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Mirrored ${res.syncResult.syncedCount} official AVM modules (${res.syncResult.resourcesCount} resources, ${res.syncResult.patternsCount} patterns, ${res.syncResult.utilitiesCount} utilities) & initialized shared repos. Level 0 Governance is now unlocked!`
      });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
      void qc.invalidateQueries({ queryKey: ["landing-zone-hierarchy"] });
      void qc.invalidateQueries({ queryKey: ["catalog-modules"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const registerAzMutation = useMutation({
    mutationFn: api.registerAzureConnection,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: res.liveAzureVerified
          ? "Azure subscription verified live via az CLI."
          : "Azure subscription saved (optional metadata)."
      });
      void qc.invalidateQueries({ queryKey: ["azure-status"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const bootstrapMutation = useMutation({
    mutationFn: api.startBootstrap,
    onSuccess: (res) => {
      setBanner({ kind: "ok", text: `Level 0 Bootstrap finished (${res.status}).` });
      void qc.invalidateQueries({ queryKey: ["bootstrap-runs"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const saveAiMutation = useMutation({
    mutationFn: api.saveAiAssistantConfig,
    onSuccess: () => {
      setAiApiKey("");
      setBanner({ kind: "ok", text: "AI provider API key encrypted & saved." });
      void qc.invalidateQueries({ queryKey: ["ai-assistant-config"] });
    },
    onError: (e: Error) => {
      setAiApiKey("");
      setBanner({ kind: "err", text: e.message });
    }
  });

  const deleteAiMutation = useMutation({
    mutationFn: api.deleteAiAssistantConfig,
    onSuccess: () => {
      setBanner({ kind: "ok", text: "AI provider configuration removed." });
      void qc.invalidateQueries({ queryKey: ["ai-assistant-config"] });
    }
  });

  function toggleBlueprint(key: string) {
    setSelectedBlueprints((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  const tokenHelperUrl =
    provider === "github"
      ? "https://github.com/settings/tokens/new?scopes=repo,read:org,workflow&description=TFAI+Enterprise+Platform"
      : provider === "gitea"
        ? `${(baseUrl || "http://localhost:3000").replace(/\/+$/, "")}/user/settings/applications`
        : organization.trim()
          ? `https://dev.azure.com/${encodeURIComponent(organization.trim())}/_usersSettings/tokens`
          : "https://dev.azure.com/";

  const initializedRepoCount = blueprints.filter((b) => b.initialized).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight text-[var(--text-primary)]">
            Quick Platform Onboarding
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
            1. Authenticate with GitHub or Azure DevOps · 2. Select Organization &amp; Click Setup to
            create all enterprise repositories with baseline Terraform, AVM wrappers &amp; pipelines.
          </p>
        </div>

        {connections.length > 0 && (
          <button
            type="button"
            onClick={() => navigate("/workloads")}
            className="btn-primary"
          >
            Open Terraform Studio <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </header>

      <div className="grid gap-3 sm:grid-cols-3" role="tablist" aria-label="Onboarding steps">
        <button
          type="button"
          role="tab"
          aria-selected={activeStep === "git"}
          onClick={() => setStep("git")}
          className="surface-card p-4 text-left transition"
          style={
            activeStep === "git"
              ? { borderColor: "var(--accent-primary)", backgroundColor: "var(--bg-surface)" }
              : { opacity: 0.85 }
          }
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--text-muted)]">Step 1 · Primary</span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
              style={{
                backgroundColor:
                  connections.length > 0 ? "var(--accent-success-soft)" : "var(--accent-warm-soft)",
                color: connections.length > 0 ? "var(--accent-success)" : "var(--accent-warm)"
              }}
            >
              {connections.length > 0
                ? `${connections.length} Account${connections.length > 1 ? "s" : ""} Connected`
                : "Required"}
            </span>
          </div>
          <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
            Authenticate &amp; Setup All Repos
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeStep === "azure"}
          onClick={() => setStep("azure")}
          className="surface-card p-4 text-left transition"
          style={
            activeStep === "azure"
              ? { borderColor: "var(--accent-primary)", backgroundColor: "var(--bg-surface)" }
              : { opacity: 0.85 }
          }
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--text-muted)]">Step 2 · Optional</span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
              style={{
                backgroundColor:
                  (az?.connections.length ?? 0) > 0
                    ? "var(--accent-success-soft)"
                    : "var(--bg-surface-subtle)",
                color:
                  (az?.connections.length ?? 0) > 0
                    ? "var(--accent-success)"
                    : "var(--text-muted)"
              }}
            >
              {(az?.connections.length ?? 0) > 0 ? "Linked" : "Optional"}
            </span>
          </div>
          <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
            Azure Subscription &amp; Remote State
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeStep === "ai"}
          onClick={() => setStep("ai")}
          className="surface-card p-4 text-left transition"
          style={
            activeStep === "ai"
              ? { borderColor: "var(--accent-primary)", backgroundColor: "var(--bg-surface)" }
              : { opacity: 0.85 }
          }
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--text-muted)]">Step 3 · Optional</span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
              style={{
                backgroundColor: aiCfg?.configured
                  ? "var(--accent-purple-soft)"
                  : "var(--bg-surface-subtle)",
                color: aiCfg?.configured ? "var(--accent-purple)" : "var(--text-muted)"
              }}
            >
              {aiCfg?.configured ? aiCfg.config?.provider : "Optional"}
            </span>
          </div>
          <div className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
            AI Provider API Key
          </div>
        </button>
      </div>

      {banner && (
        <div
          role={banner.kind === "err" ? "alert" : "status"}
          className="surface-card flex items-center gap-2.5 px-4 py-3 text-sm"
          style={{
            borderColor: banner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)",
            backgroundColor:
              banner.kind === "ok" ? "var(--accent-success-soft)" : "var(--accent-danger-soft)",
            color: banner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)"
          }}
        >
          {banner.kind === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {activeStep === "git" && (
        <div className="space-y-6">
          {/* Card 1: Easy Authenticate */}
          <section className="surface-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Step 1A · Authenticate GitHub or Azure DevOps
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Choose your platform below and authenticate once. Your credentials stay encrypted
                  with AES-256-GCM on the backend and are used to create &amp; push repositories.
                </p>
              </div>
              {activeGitConn && (
                <div
                  className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium"
                  style={{
                    borderColor: "var(--accent-success)",
                    backgroundColor: "var(--accent-success-soft)",
                    color: "var(--accent-success)"
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Connected: {activeGitConn.provider} · {activeGitConn.organization}
                  {activeGitConn.project ? ` / ${activeGitConn.project}` : ""}
                </div>
              )}
            </div>

            {/* Visual Provider Picker */}
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setProvider("github");
                  setAuthMethod("pat_encrypted");
                  setBaseUrl("");
                }}
                className="surface-inset flex items-start gap-3 p-4 text-left transition"
                style={
                  provider === "github"
                    ? {
                        borderColor: "var(--accent-primary)",
                        backgroundColor: "var(--accent-primary-soft)"
                      }
                    : {}
                }
              >
                <div className="surface-card flex h-9 w-9 shrink-0 items-center justify-center">
                  <GitBranch className="h-4.5 w-4.5 text-[var(--accent-primary)]" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    GitHub / GitHub Enterprise
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Auto-discovers your GitHub user &amp; organizations on sign-in.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProvider("azure_devops");
                  setAuthMethod("pat_encrypted");
                  setBaseUrl("");
                }}
                className="surface-inset flex items-start gap-3 p-4 text-left transition"
                style={
                  provider === "azure_devops"
                    ? {
                        borderColor: "var(--accent-primary)",
                        backgroundColor: "var(--accent-primary-soft)"
                      }
                    : {}
                }
              >
                <div className="surface-card flex h-9 w-9 shrink-0 items-center justify-center">
                  <Layers className="h-4.5 w-4.5 text-[var(--accent-primary)]" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Azure DevOps Repos
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Auto-discovers Projects &amp; native 13-stage YAML pipelines.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProvider("gitea");
                  setAuthMethod("pat_encrypted");
                  setBaseUrl("http://localhost:3000");
                }}
                className="surface-inset flex items-start gap-3 p-4 text-left transition"
                style={
                  provider === "gitea"
                    ? {
                        borderColor: "var(--accent-primary)",
                        backgroundColor: "var(--accent-primary-soft)"
                      }
                    : {}
                }
              >
                <div className="surface-card flex h-9 w-9 shrink-0 items-center justify-center">
                  <FolderGit2 className="h-4.5 w-4.5 text-[var(--accent-success)]" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Gitea (Local Docker)
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Full local sandbox testing against Gitea container API v1.
                  </div>
                </div>
              </button>
            </div>

            <form
              className="mt-5 space-y-4 border-t border-[var(--border-subtle)] pt-5"
              onSubmit={(e) => {
                e.preventDefault();
                connectGitMutation.mutate({
                  provider,
                  authMethod,
                  organization: organization.trim() || undefined,
                  project: project.trim() || undefined,
                  baseUrl: baseUrl.trim() || undefined,
                  token
                });
              }}
            >
              <div className="grid gap-4 md:grid-cols-12">
                {provider === "azure_devops" ? (
                  <div className="md:col-span-4">
                    <label
                      htmlFor={`${baseId}-ado-org`}
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Azure DevOps Organization or URL *
                    </label>
                    <input
                      id={`${baseId}-ado-org`}
                      required
                      placeholder="my-org or https://dev.azure.com/my-org"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      className="input-material mt-1.5 w-full"
                    />
                  </div>
                ) : (
                  <div className="md:col-span-4">
                    <label
                      htmlFor={`${baseId}-gh-org`}
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      {provider === "gitea"
                        ? "Target Gitea Org (optional — auto-detected)"
                        : "Target GitHub Org (optional — auto-detected)"}
                    </label>
                    <input
                      id={`${baseId}-gh-org`}
                      placeholder="Leave blank to auto-detect org / user"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      className="input-material mt-1.5 w-full"
                    />
                  </div>
                )}

                <div className="md:col-span-5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`${baseId}-token`}
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      {provider === "github"
                        ? "GitHub Personal / Fine-grained Token *"
                        : provider === "gitea"
                          ? "Gitea Access Token *"
                          : "Azure DevOps Scoped Token / OAuth Bearer *"}
                    </label>
                    <a
                      href={tokenHelperUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      Generate token <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <input
                    id={`${baseId}-token`}
                    type="password"
                    required
                    autoComplete="off"
                    placeholder={
                      provider === "github"
                        ? "ghp_... or github_pat_... (repo, read:org, workflow)"
                        : provider === "gitea"
                          ? "Paste Gitea API token (all scopes)..."
                          : "Paste ADO token (Code Read & Write, Project Read)..."
                    }
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    className="input-material mt-1.5 w-full font-mono"
                  />
                </div>

                <div className="flex items-end gap-2 md:col-span-3">
                  <button
                    type="submit"
                    disabled={connectGitMutation.isPending}
                    className="btn-primary w-full"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {connectGitMutation.isPending ? "Authenticating..." : "Authenticate & Connect"}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {oauthAvailable ? (
                    <button
                      type="button"
                      onClick={() =>
                        oauthStartMutation.mutate({
                          p: provider,
                          org: organization || undefined
                        })
                      }
                      className="btn-secondary"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      Authenticate with {provider === "github" ? "GitHub OAuth" : "Microsoft Entra ID"}
                    </button>
                  ) : (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Want 1-click browser OAuth redirect instead? Configure{" "}
                      <code className="font-mono">
                        {provider === "github"
                          ? "GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET"
                          : "ADO_CLIENT_ID / ADO_CLIENT_SECRET"}
                      </code>{" "}
                      in <code className="font-mono">.env</code>.
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAdvancedGit((v) => !v)}
                  className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {showAdvancedGit ? "Hide advanced options" : "Advanced options (Enterprise URL / Auth type)"}
                </button>
              </div>

              {showAdvancedGit && (
                <div className="surface-inset grid gap-3 p-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Auth Mechanism
                    </label>
                    <select
                      value={authMethod}
                      onChange={(e) => setAuthMethod(e.target.value as GitAuthMethod)}
                      className="input-material mt-1 w-full"
                    >
                      {provider === "github" ? (
                        <>
                          <option value="pat_encrypted">Personal / Fine-grained Token</option>
                          <option value="github_app">GitHub App Installation Token</option>
                          <option value="oauth">GitHub OAuth Token</option>
                        </>
                      ) : (
                        <>
                          <option value="pat_encrypted">Scoped ADO Token</option>
                          <option value="ado_oauth">Entra OAuth Bearer</option>
                        </>
                      )}
                    </select>
                  </div>
                  {provider === "azure_devops" ? (
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Initial ADO Project (optional)
                      </label>
                      <input
                        placeholder="Auto-selected if blank"
                        value={project}
                        onChange={(e) => setProject(e.target.value)}
                        className="input-material mt-1 w-full"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        {provider === "gitea"
                          ? "Gitea Server URL"
                          : "Custom GitHub Enterprise API URL"}
                      </label>
                      <input
                        placeholder={
                          provider === "gitea" ? "http://localhost:3000" : "https://api.github.com"
                        }
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        className="input-material mt-1 w-full"
                      />
                    </div>
                  )}
                </div>
              )}
            </form>
          </section>

          {/* Card 2: Select Discovered Org/Project & 1-Click Initialize ALL Enterprise Repos */}
          <section className="surface-card space-y-5 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Step 1B · One-Click Enterprise Repository Setup ({initializedRepoCount}/{blueprints.length} ready)
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Automatically creates every selected CAF repository in your authenticated account
                  and commits the pinned AVM wrappers, shared 13-stage YAML pipelines, and L0–L2 /
                  AI Gateway templates.
                </p>
              </div>

              {connections.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Active Git Connection"
                    value={activeGitConn?.id ?? ""}
                    onChange={(e) => setSelectedConnId(e.target.value)}
                    className="input-material !min-h-[2rem] !py-1 !text-xs"
                  >
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.provider}: {c.organization}
                      </option>
                    ))}
                  </select>

                  {activeGitConn && (orgsQuery.data?.organizations.length ?? 0) > 0 && (
                    <select
                      aria-label="Target Organization"
                      value={activeGitConn.organization}
                      onChange={(e) =>
                        updateConnMutation.mutate({
                          id: activeGitConn.id,
                          payload: { organization: e.target.value }
                        })
                      }
                      className="input-material !min-h-[2rem] !py-1 !text-xs"
                    >
                      {orgsQuery.data!.organizations.map((o) => (
                        <option key={o.id} value={o.name}>
                          Org: {o.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {activeGitConn?.provider === "azure_devops" &&
                    (projectsQuery.data?.projects.length ?? 0) > 0 && (
                      <select
                        aria-label="Target Azure DevOps Project"
                        value={activeGitConn.project ?? ""}
                        onChange={(e) =>
                          updateConnMutation.mutate({
                            id: activeGitConn.id,
                            payload: { project: e.target.value || null }
                          })
                        }
                        className="input-material !min-h-[2rem] !py-1 !text-xs"
                      >
                        <option value="">Select ADO Project...</option>
                        {projectsQuery.data!.projects.map((p) => (
                          <option key={p.id} value={p.name}>
                            Project: {p.name}
                          </option>
                        ))}
                      </select>
                    )}
                </div>
              )}
            </div>

            {!activeGitConn ? (
              <div className="surface-inset p-6 text-center text-xs text-[var(--text-muted)]">
                Authenticate with GitHub or Azure DevOps in <strong>Step 1A</strong> above to
                unlock one-click repository initialization.
              </div>
            ) : (
              <>
                {/* Explicit AVM Full-Mirror User Consent */}
                <label className="surface-inset flex cursor-pointer items-start gap-3 p-3.5 text-xs">
                  <input
                    type="checkbox"
                    checked={consentMirrorAllAvm}
                    onChange={(e) => setConsentMirrorAllAvm(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      Mirror all official Microsoft AVM modules (Resources, Patterns &amp; Utilities)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      Initializes <code className="font-mono">azure-shared-avm-enterprise-modules</code>{" "}
                      and <code className="font-mono">azure-shared-pipeline-templates</code> so Level
                      0–3 repositories stay configuration-only (<code className="font-mono">.tfvars</code>).
                    </p>
                  </div>
                </label>

                {/* Primary Setup Action + Sequential Next Step */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={setupAvmMutation.isPending}
                      onClick={() =>
                        setupAvmMutation.mutate({
                          gitConnectionId: activeGitConn.id,
                          organization: activeGitConn.organization,
                          project: activeGitConn.project ?? undefined,
                          provisionSharedRepos: true
                        })
                      }
                      className="btn-primary"
                    >
                      <FolderPlus className="h-4 w-4" />
                      {setupAvmMutation.isPending
                        ? "Cloning & Initializing AVM Repositories..."
                        : "Initialize AVM & Pipeline Repositories"}
                    </button>

                    <button
                      type="button"
                      onClick={() => setStep("azure")}
                      className="btn-secondary"
                    >
                      Azure Subscription (Optional)
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate("/landing-zones?stage=level0")}
                    className="btn-primary"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Next: Level 0 Governance →
                  </button>
                </div>

                {/* Advanced Manual Multi-Repo Provisioning */}
                <details className="surface-inset p-3.5 text-xs">
                  <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                    Advanced: Manually select &amp; batch-provision individual Level 0–2 repositories
                  </summary>
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-[var(--text-muted)]">Presets:</span>
                        <button
                          type="button"
                          onClick={() => setSelectedBlueprints([...CORE_KEYS])}
                          className="btn-secondary !min-h-[1.85rem] !px-2.5 !py-1 !text-xs"
                        >
                          Core Foundation (4)
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedBlueprints([...CORE_KEYS, ...HUB_KEYS])}
                          className="btn-secondary !min-h-[1.85rem] !px-2.5 !py-1 !text-xs"
                        >
                          Core + Regional Hubs (7)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedBlueprints([...CORE_KEYS, ...HUB_KEYS, ...GATEWAY_KEYS])
                          }
                          className="btn-secondary !min-h-[1.85rem] !px-2.5 !py-1 !text-xs"
                        >
                          Full Enterprise Fleet (10)
                        </button>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
                          <input
                            type="radio"
                            name="init-mode"
                            checked={!createPullRequests}
                            onChange={() => setCreatePullRequests(false)}
                          />
                          <span>Commit directly to main</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
                          <input
                            type="radio"
                            name="init-mode"
                            checked={createPullRequests}
                            onChange={() => setCreatePullRequests(true)}
                          />
                          <span>Open PR per repo</span>
                        </label>
                      </div>
                    </div>

                    <div className="grid gap-2.5 md:grid-cols-2">
                      {blueprints.map((bp) => {
                        const checked = selectedBlueprints.includes(bp.key);
                        return (
                          <label
                            key={bp.key}
                            className="surface-card flex cursor-pointer items-start justify-between gap-3 p-3 text-xs transition"
                            style={
                              checked
                                ? { borderColor: "var(--accent-primary)" }
                                : { opacity: 0.72 }
                            }
                          >
                            <div className="flex min-w-0 items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleBlueprint(bp.key)}
                                className="mt-0.5"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate font-mono font-semibold text-[var(--text-primary)]">
                                    {bp.repoName}
                                  </span>
                                  <span className="rounded bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                    {bp.hierarchyLevel}
                                  </span>
                                </div>
                                <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                                  {bp.purpose}
                                </p>
                              </div>
                            </div>
                            {bp.initialized ? (
                              <span
                                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{
                                  backgroundColor: "var(--accent-success-soft)",
                                  color: "var(--accent-success)"
                                }}
                              >
                                <CheckCircle2 className="h-3 w-3" /> Ready
                              </span>
                            ) : (
                              <span className="shrink-0 rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                                New
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={
                          selectedBlueprints.length === 0 || batchProvisionMutation.isPending
                        }
                        onClick={() =>
                          batchProvisionMutation.mutate({
                            gitConnectionId: activeGitConn.id,
                            blueprintKeys: selectedBlueprints,
                            organization: activeGitConn.organization,
                            project: activeGitConn.project ?? undefined,
                            createPullRequest: createPullRequests,
                            consentMirrorAllAvm
                          })
                        }
                        className="btn-secondary"
                      >
                        {batchProvisionMutation.isPending
                          ? `Provisioning ${selectedBlueprints.length}...`
                          : `Provision ${selectedBlueprints.length} Selected`}
                      </button>
                    </div>
                  </div>
                </details>

                {/* Live Batch Execution Report */}
                {batchResults && (
                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Repository Initialization Results
                    </div>
                    <div className="grid gap-2 md:grid-cols-2">
                      {batchResults.map((r) => (
                        <div
                          key={r.blueprintKey}
                          className="surface-inset flex items-center justify-between gap-2 p-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {r.status === "failed" ? (
                                <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--accent-danger)]" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-success)]" />
                              )}
                              <span className="truncate font-mono font-semibold text-[var(--text-primary)]">
                                {r.repoName}
                              </span>
                            </div>
                            {r.error ? (
                              <div className="mt-1 text-[11px] text-[var(--accent-danger)]">
                                {r.error}
                              </div>
                            ) : (
                              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                                {r.status === "created"
                                  ? `${r.changedFilesCount} files pushed`
                                  : "Already up to date"}
                                {r.commitSha ? ` · ${r.commitSha.slice(0, 7)}` : ""}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {r.pullRequestUrl && (
                              <a
                                href={r.pullRequestUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                              >
                                PR <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {r.repoUrl && (
                              <a
                                href={r.repoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                              >
                                Repo <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {activeStep === "azure" && (
        <section className="surface-card space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cloud className="h-5 w-5" style={{ color: "var(--accent-primary)" }} />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Step 2 · Azure Subscription &amp; Level 0 State Backend
              </h2>
              <span className="rounded bg-[var(--bg-surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                Optional — configure now or later
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => navigate("/landing-zones?stage=level0")}
                className="btn-secondary"
              >
                Skip Subscription &amp; Start Level 0 <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => setStep("ai")} className="btn-secondary">
                Optional AI Key
              </button>
            </div>
          </div>

          <div className="surface-inset flex items-center gap-2 px-4 py-2.5 text-xs">
            {az?.authenticated ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[var(--accent-success)]" />
                <span className="text-[var(--accent-success)]">
                  Azure CLI active: {az.account?.name} ({az.account?.id})
                </span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 text-[var(--accent-warning)]" />
                <span className="text-[var(--text-secondary)]">
                  Not required to generate Terraform code or push PRs. Link a subscription when
                  ready for live Azure Level 0 backend bootstrap.
                </span>
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Tenant ID (Optional)
              </label>
              <input
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="input-material mt-1 w-full font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Subscription ID (Optional)
              </label>
              <input
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={subscriptionId}
                onChange={(e) => setSubscriptionId(e.target.value)}
                className="input-material mt-1 w-full font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Subscription Label
              </label>
              <input
                placeholder="Enterprise-Platform-Sub"
                value={subscriptionName}
                onChange={(e) => setSubscriptionName(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Backend Storage Account
              </label>
              <input
                value={storageAccountName}
                onChange={(e) => setStorageAccountName(e.target.value)}
                className="input-material mt-1 w-full font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Primary Region
              </label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>
            <label className="flex items-center gap-2 pt-6 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={executeLiveApply}
                onChange={(e) => setExecuteLiveApply(e.target.checked)}
              />
              Live Azure Apply + State Migration
            </label>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!tenantId || !subscriptionId}
              onClick={() =>
                registerAzMutation.mutate({
                  tenantId,
                  subscriptionId,
                  subscriptionName: subscriptionName || "Azure Subscription",
                  authMode: "wif_oidc",
                  backendStorageAccount: storageAccountName,
                  backendResourceGroup: `rg-level0-bootstrap-${location}`
                })
              }
              className="btn-secondary"
            >
              Validate &amp; Save Subscription
            </button>
            <button
              type="button"
              disabled={!tenantId || !subscriptionId || bootstrapMutation.isPending}
              onClick={() =>
                bootstrapMutation.mutate({
                  subscriptionId,
                  tenantId,
                  location,
                  storageAccountName,
                  resourceGroupName: `rg-level0-bootstrap-${location}`,
                  gitConnectionId: activeGitConn?.id,
                  executeLiveAzureApply: executeLiveApply,
                  seedEnterpriseRepositories: false
                })
              }
              className="btn-primary"
            >
              <Play className="h-3.5 w-3.5" /> Run Level 0 Bootstrap
            </button>
          </div>

          {(runsQuery.data?.runs.length ?? 0) > 0 && (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Bootstrap History
              </div>
              {runsQuery.data!.runs.slice(0, 3).map((r) => (
                <div key={r.id} className="surface-inset p-3 text-xs">
                  <span className="font-mono text-[var(--accent-primary)]">{r.stage}</span> —{" "}
                  <span className="uppercase text-[var(--accent-success)]">{r.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeStep === "ai" && (
        <section className="surface-card space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[var(--accent-purple)]" />
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Step 3 · AI Provider API Key (Optional)
              </h2>
            </div>
            <button type="button" onClick={() => navigate("/workloads")} className="btn-primary">
              <Sparkles className="h-3.5 w-3.5" /> Open Terraform Studio
            </button>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Standard AVM Terraform generation and Go HCL AST merging are deterministic and require{" "}
            <strong>no AI key</strong>. Add an encrypted API key below only if you want optional
            AI-assisted property recommendations in Terraform Studio.
          </p>

          {aiCfg?.configured && aiCfg.config && (
            <div
              className="surface-inset flex items-center justify-between px-4 py-3 text-xs"
              style={{
                borderColor: "var(--accent-purple)",
                backgroundColor: "var(--accent-purple-soft)"
              }}
            >
              <div>
                <span className="font-semibold text-[var(--text-primary)]">
                  Active AI Provider: {aiCfg.config.provider}
                </span>
                <span className="ml-3 font-mono text-[var(--text-secondary)]">
                  Model: {aiCfg.config.model}
                </span>
              </div>
              <button
                type="button"
                onClick={() => deleteAiMutation.mutate()}
                className="inline-flex items-center gap-1 font-medium text-[var(--accent-danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove Key
              </button>
            </div>
          )}

          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveAiMutation.mutate({
                provider: aiProvider,
                model: aiModel,
                endpoint: aiEndpoint || undefined,
                apiKey: aiApiKey
              });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  AI Provider
                </label>
                <select
                  value={aiProvider}
                  onChange={(e) => {
                    const p = e.target.value as typeof aiProvider;
                    setAiProvider(p);
                    setAiModel(
                      p === "anthropic"
                        ? "claude-sonnet-4-20250514"
                        : p === "gemini"
                          ? "gemini-2.5-flash"
                          : "gpt-4o"
                    );
                  }}
                  className="input-material mt-1 w-full"
                >
                  <option value="azure_openai">Azure OpenAI / Microsoft Foundry</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Model / Deployment Name
                </label>
                <input
                  required
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="input-material mt-1 w-full font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Endpoint URL {aiProvider === "azure_openai" ? "(Required)" : "(Optional)"}
                </label>
                <input
                  required={aiProvider === "azure_openai"}
                  placeholder="https://my-foundry.openai.azure.com"
                  value={aiEndpoint}
                  onChange={(e) => setAiEndpoint(e.target.value)}
                  className="input-material mt-1 w-full"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                API Key (encrypted AES-256-GCM at rest)
              </label>
              <input
                type="password"
                required
                autoComplete="off"
                placeholder="Paste AI API key..."
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>

            <div className="flex gap-3 pt-1">
              <button type="submit" disabled={saveAiMutation.isPending} className="btn-primary">
                Encrypt &amp; Save AI Key
              </button>
              <button type="button" onClick={() => navigate("/workloads")} className="btn-secondary">
                Launch Terraform Studio →
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

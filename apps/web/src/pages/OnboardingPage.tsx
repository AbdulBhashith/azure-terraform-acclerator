import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  ExternalLink,
  FolderPlus,
  GitBranch,
  KeyRound,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2
} from "lucide-react";
import type { GitAuthMethod, GitProviderType } from "@tfai/shared";
import { api } from "../api/client";

type WizardStep = "git" | "azure" | "ai" | "ready";

export function OnboardingPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const stepParam = (searchParams.get("step") as WizardStep | null) ?? "git";

  const [activeStep, setActiveStep] = useState<WizardStep>(stepParam);
  useEffect(() => {
    if (["git", "azure", "ai", "ready"].includes(stepParam)) {
      setActiveStep(stepParam);
    }
  }, [stepParam]);

  const setStep = (s: WizardStep) => {
    setActiveStep(s);
    setSearchParams({ step: s });
  };

  const gitQuery = useQuery({ queryKey: ["git-connections"], queryFn: api.listGitConnections });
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

  const [provider, setProvider] = useState<GitProviderType>("azure_devops");
  const [authMethod, setAuthMethod] = useState<GitAuthMethod>("ado_oauth");
  const [organization, setOrganization] = useState("");
  const [project, setProject] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");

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
  const activeGitConn = connections[0];
  const az = azureQuery.data;
  const aiCfg = aiConfigQuery.data;

  const connectGitMutation = useMutation({
    mutationFn: api.connectGit,
    onSuccess: (res) => {
      setToken("");
      setBanner({
        kind: "ok",
        text: `${res.validation.message} — ready to initialize repositories or proceed to Terraform Studio.`
      });
      void qc.invalidateQueries({ queryKey: ["git-connections"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => {
      setToken("");
      setBanner({ kind: "err", text: e.message });
    }
  });

  const oauthStartMutation = useMutation({
    mutationFn: ({ p, org }: { p: GitProviderType; org?: string }) => api.startGitOAuth(p, org),
    onSuccess: (res) => {
      window.location.href = res.authorizeUrl;
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const provisionRepoMutation = useMutation({
    mutationFn: api.provisionBlueprintRepo,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Initialized '${res.repository.name}' (${res.changedFilesCount} files committed)`
      });
      void qc.invalidateQueries({ queryKey: ["landing-zone-hierarchy"] });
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

  const steps: Array<{
    key: WizardStep;
    num: number;
    title: string;
    badge: string;
    done: boolean;
  }> = [
    { key: "git", num: 1, title: "Connect GitHub / ADO", badge: "Primary", done: connections.length > 0 },
    { key: "azure", num: 2, title: "Azure Subscription", badge: "Optional", done: (az?.connections.length ?? 0) > 0 },
    { key: "ai", num: 3, title: "AI Provider API Key", badge: "Optional", done: Boolean(aiCfg?.configured) },
    { key: "ready", num: 4, title: "Launch Studio", badge: "Ready", done: connections.length > 0 }
  ];

  const coreBlueprints = (hierarchyQuery.data?.blueprints ?? []).filter((b) =>
    ["shared-avm", "shared-pipelines", "level0", "level1"].includes(b.key)
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-editorial text-3xl font-medium tracking-tight" style={{ color: "var(--text-primary)" }}>
          Platform Setup Wizard
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Connect <strong>Azure DevOps</strong> or <strong>GitHub</strong> first to initialize
          enterprise repositories. Azure Subscription and AI API Keys are optional.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-4" role="tablist" aria-label="Onboarding steps">
        {steps.map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={activeStep === s.key}
            onClick={() => setStep(s.key)}
            className="surface-card p-3.5 text-left transition"
            style={
              activeStep === s.key
                ? { borderColor: "var(--accent-primary)", backgroundColor: "var(--bg-surface)" }
                : { opacity: 0.85 }
            }
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold" style={{ color: "var(--text-muted)" }}>
                Step {s.num}
              </span>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  backgroundColor: s.done
                    ? "var(--accent-success-soft)"
                    : s.badge === "Primary"
                      ? "var(--accent-warm-soft)"
                      : "var(--bg-surface-subtle)",
                  color: s.done
                    ? "var(--accent-success)"
                    : s.badge === "Primary"
                      ? "var(--accent-warm)"
                      : "var(--text-muted)"
                }}
              >
                {s.done ? "Configured" : s.badge}
              </span>
            </div>
            <div className="mt-1.5 text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              {s.title}
            </div>
          </button>
        ))}
      </div>

      {banner && (
        <div
          className="surface-card px-4 py-3 text-sm"
          style={{
            borderColor: banner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)",
            backgroundColor: banner.kind === "ok" ? "var(--accent-success-soft)" : "var(--accent-danger-soft)",
            color: banner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)"
          }}
        >
          {banner.text}
        </div>
      )}

      {activeStep === "git" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="surface-card space-y-4 p-6 lg:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="h-5 w-5" style={{ color: "var(--accent-primary)" }} />
                <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                  1. Connect Azure DevOps or GitHub
                </h2>
              </div>
              <button
                type="button"
                onClick={() => oauthStartMutation.mutate({ p: provider, org: organization || undefined })}
                className="btn-secondary text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" /> OAuth Sign In
              </button>
            </div>

            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                connectGitMutation.mutate({
                  provider,
                  authMethod,
                  organization,
                  project: project || undefined,
                  baseUrl: baseUrl || undefined,
                  token
                });
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    Git Provider
                  </label>
                  <select
                    value={provider}
                    onChange={(e) => {
                      const p = e.target.value as GitProviderType;
                      setProvider(p);
                      setAuthMethod(p === "github" ? "github_app" : "ado_oauth");
                    }}
                    className="input-material mt-1 w-full"
                  >
                    <option value="azure_devops">Azure DevOps Repos</option>
                    <option value="github">GitHub / GitHub Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    Auth Method
                  </label>
                  <select
                    value={authMethod}
                    onChange={(e) => setAuthMethod(e.target.value as GitAuthMethod)}
                    className="input-material mt-1 w-full"
                  >
                    {provider === "github" ? (
                      <>
                        <option value="github_app">GitHub App Token</option>
                        <option value="oauth">GitHub OAuth Token</option>
                        <option value="pat_encrypted">Fine-grained Token</option>
                      </>
                    ) : (
                      <>
                        <option value="ado_oauth">Entra OAuth Bearer</option>
                        <option value="pat_encrypted">Scoped ADO Token</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    Organization / Owner
                  </label>
                  <input
                    required
                    placeholder={provider === "github" ? "my-org" : "my-ado-org"}
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    className="input-material mt-1 w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    {provider === "azure_devops" ? "ADO Project" : "Custom API URL (optional)"}
                  </label>
                  {provider === "azure_devops" ? (
                    <input
                      placeholder="Platform-LandingZones"
                      value={project}
                      onChange={(e) => setProject(e.target.value)}
                      className="input-material mt-1 w-full"
                    />
                  ) : (
                    <input
                      placeholder="https://api.github.com"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      className="input-material mt-1 w-full"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Access Token (encrypted AES-256-GCM server-side)
                </label>
                <input
                  type="password"
                  required
                  autoComplete="off"
                  placeholder="Paste token..."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="input-material mt-1 w-full"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="submit"
                  disabled={connectGitMutation.isPending}
                  className="btn-primary"
                >
                  {connectGitMutation.isPending ? "Validating..." : "Validate & Connect Git"}
                </button>
                <button
                  type="button"
                  onClick={() => setStep("azure")}
                  className="btn-secondary"
                >
                  Next: Optional Azure Sub <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          </section>

          <section className="surface-card space-y-4 p-6 lg:col-span-6">
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Initialize Core Enterprise Repositories
            </h2>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Once connected, initialize the shared AVM wrapper, pipeline template, and Level 0/1
              repositories directly in your Git organization.
            </p>
            <div className="space-y-2.5">
              {coreBlueprints.map((bp) => (
                <div
                  key={bp.key}
                  className="surface-inset flex items-center justify-between p-3 text-xs"
                >
                  <div>
                    <div className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                      {bp.repoName}
                    </div>
                    <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {bp.hierarchyLevel}
                    </div>
                  </div>
                  {bp.initialized ? (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--accent-success-soft)",
                        color: "var(--accent-success)"
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Initialized
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={!activeGitConn || provisionRepoMutation.isPending}
                      onClick={() =>
                        provisionRepoMutation.mutate({
                          gitConnectionId: activeGitConn!.id,
                          blueprintKey: bp.key,
                          createPullRequest: true
                        })
                      }
                      className="btn-primary text-xs"
                    >
                      <FolderPlus className="h-3.5 w-3.5" /> Initialize
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {activeStep === "azure" && (
        <section className="surface-card space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cloud className="h-5 w-5" style={{ color: "var(--accent-primary)" }} />
              <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                2. Azure Subscription &amp; Level 0 State Backend
              </h2>
              <span
                className="rounded px-2 py-0.5 text-[11px]"
                style={{ backgroundColor: "var(--bg-surface-subtle)", color: "var(--text-secondary)" }}
              >
                Optional — configure now or later
              </span>
            </div>
            <button type="button" onClick={() => setStep("ai")} className="btn-secondary">
              Skip for now <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="surface-inset flex items-center gap-2 px-4 py-2.5 text-xs">
            {az?.authenticated ? (
              <>
                <CheckCircle2 className="h-4 w-4" style={{ color: "var(--accent-success)" }} />
                <span style={{ color: "var(--accent-success)" }}>
                  Azure CLI active: {az.account?.name} ({az.account?.id})
                </span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4" style={{ color: "var(--accent-warning)" }} />
                <span style={{ color: "var(--text-secondary)" }}>
                  Not required to generate Terraform code or open PRs. Link a subscription when ready
                  for live Azure Level 0 bootstrap or deployments.
                </span>
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Backend Storage Account
              </label>
              <input
                value={storageAccountName}
                onChange={(e) => setStorageAccountName(e.target.value)}
                className="input-material mt-1 w-full font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Primary Region
              </label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>
            <label className="flex items-center gap-2 pt-6 text-xs" style={{ color: "var(--text-secondary)" }}>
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
            <div className="space-y-2 border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
              <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                Bootstrap History
              </div>
              {runsQuery.data!.runs.slice(0, 3).map((r) => (
                <div key={r.id} className="surface-inset p-3 text-xs">
                  <span className="font-mono" style={{ color: "var(--accent-primary)" }}>{r.stage}</span> —{" "}
                  <span className="uppercase" style={{ color: "var(--accent-success)" }}>{r.status}</span>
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
              <KeyRound className="h-5 w-5" style={{ color: "var(--accent-purple)" }} />
              <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                3. AI Provider API Key (Optional)
              </h2>
            </div>
            <button type="button" onClick={() => setStep("ready")} className="btn-secondary">
              Skip for now <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
            Standard AVM Terraform generation and Go HCL AST merging are deterministic and require{" "}
            <strong>no AI key</strong>. Add an encrypted API key below only if you want optional
            AI-assisted property recommendations in Terraform Studio.
          </p>

          {aiCfg?.configured && aiCfg.config && (
            <div
              className="surface-inset flex items-center justify-between px-4 py-3 text-xs"
              style={{ borderColor: "var(--accent-purple)", backgroundColor: "var(--accent-purple-soft)" }}
            >
              <div>
                <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                  Active AI Provider: {aiCfg.config.provider}
                </span>
                <span className="ml-3 font-mono" style={{ color: "var(--text-secondary)" }}>
                  Model: {aiCfg.config.model}
                </span>
              </div>
              <button
                type="button"
                onClick={() => deleteAiMutation.mutate()}
                className="inline-flex items-center gap-1 font-medium"
                style={{ color: "var(--accent-danger)" }}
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
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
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
              <button type="button" onClick={() => setStep("ready")} className="btn-secondary">
                Continue →
              </button>
            </div>
          </form>
        </section>
      )}

      {activeStep === "ready" && (
        <section className="surface-card space-y-5 p-6">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" style={{ color: "var(--accent-success)" }} />
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Ready to Generate &amp; Deploy
            </h2>
          </div>
          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="surface-inset p-4">
              <div style={{ color: "var(--text-muted)" }}>Git Provider (Primary)</div>
              <div className="mt-1 font-semibold" style={{ color: "var(--text-primary)" }}>
                {activeGitConn
                  ? `${activeGitConn.provider}: ${activeGitConn.organization}`
                  : "Not connected yet"}
              </div>
            </div>
            <div className="surface-inset p-4">
              <div style={{ color: "var(--text-muted)" }}>Azure Subscription (Optional)</div>
              <div className="mt-1 font-semibold" style={{ color: "var(--text-primary)" }}>
                {(az?.connections.length ?? 0) > 0 ? "Linked" : "Skipped (configure anytime)"}
              </div>
            </div>
            <div className="surface-inset p-4">
              <div style={{ color: "var(--text-muted)" }}>AI Code Assist (Optional)</div>
              <div className="mt-1 font-semibold" style={{ color: "var(--text-primary)" }}>
                {aiCfg?.configured
                  ? `${aiCfg.config?.provider} (${aiCfg.config?.model})`
                  : "Disabled (AVM deterministic mode)"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => navigate("/workloads")} className="btn-primary">
              Open Terraform Studio →
            </button>
            <button type="button" onClick={() => navigate("/ai-landing-zone")} className="btn-secondary">
              Configure AI Landing Zone →
            </button>
            <button type="button" onClick={() => navigate("/landing-zones")} className="btn-secondary">
              Manage L0–L3 Repositories →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

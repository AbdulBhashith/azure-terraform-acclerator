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

  // Step 1: Git State
  const [provider, setProvider] = useState<GitProviderType>("azure_devops");
  const [authMethod, setAuthMethod] = useState<GitAuthMethod>("ado_oauth");
  const [organization, setOrganization] = useState("");
  const [project, setProject] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");

  // Step 2: Optional Azure State
  const [tenantId, setTenantId] = useState("");
  const [subscriptionId, setSubscriptionId] = useState("");
  const [subscriptionName, setSubscriptionName] = useState("");
  const [storageAccountName, setStorageAccountName] = useState("sttfstateentl0global01");
  const [location, setLocation] = useState("southeastasia");
  const [executeLiveApply, setExecuteLiveApply] = useState(false);

  // Step 3: Optional AI API Key State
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
        text: `${res.validation.message} — you can now initialize repositories or skip optional steps and start generating Terraform.`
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
    {
      key: "git",
      num: 1,
      title: "Connect GitHub / Azure DevOps",
      badge: "Primary",
      done: connections.length > 0
    },
    {
      key: "azure",
      num: 2,
      title: "Azure Subscription & Backend",
      badge: "Optional",
      done: (az?.connections.length ?? 0) > 0
    },
    {
      key: "ai",
      num: 3,
      title: "AI Provider API Key",
      badge: "Optional",
      done: Boolean(aiCfg?.configured)
    },
    {
      key: "ready",
      num: 4,
      title: "Start Building",
      badge: "Launch",
      done: connections.length > 0
    }
  ];

  const coreBlueprints = (hierarchyQuery.data?.blueprints ?? []).filter((b) =>
    ["shared-avm", "shared-pipelines", "level0", "level1"].includes(b.key)
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">Platform Setup Wizard</h1>
        <p className="mt-1 text-sm text-slate-400">
          Start by connecting <strong>Azure DevOps</strong> or <strong>GitHub</strong> so you can
          initialize enterprise repositories. Azure Subscription and AI API Keys are optional and can
          be configured now or added later.
        </p>
      </div>

      {/* Interactive 4-Step Stepper */}
      <div className="grid gap-3 sm:grid-cols-4">
        {steps.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStep(s.key)}
            className={`rounded-xl border p-3.5 text-left transition ${
              activeStep === s.key
                ? "border-sky-500 bg-sky-500/15"
                : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-300">Step {s.num}</span>
              <span
                className={`rounded px-1.5 py-0.5 font-medium ${
                  s.done
                    ? "bg-emerald-500/20 text-emerald-300"
                    : s.badge === "Primary"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-slate-800 text-slate-400"
                }`}
              >
                {s.done ? "Configured" : s.badge}
              </span>
            </div>
            <div className="mt-1.5 text-xs font-semibold text-white">{s.title}</div>
          </button>
        ))}
      </div>

      {banner && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            banner.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* STEP 1: PRIMARY GIT CONNECTION & REPO INITIALIZATION */}
      {activeStep === "git" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="h-5 w-5 text-sky-400" />
                <h2 className="text-base font-semibold text-white">
                  1. Connect Azure DevOps or GitHub
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  oauthStartMutation.mutate({ p: provider, org: organization || undefined })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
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
                  <label className="block text-xs text-slate-400">Git Provider</label>
                  <select
                    value={provider}
                    onChange={(e) => {
                      const p = e.target.value as GitProviderType;
                      setProvider(p);
                      setAuthMethod(p === "github" ? "github_app" : "ado_oauth");
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="azure_devops">Azure DevOps Repos</option>
                    <option value="github">GitHub / GitHub Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Auth Method</label>
                  <select
                    value={authMethod}
                    onChange={(e) => setAuthMethod(e.target.value as GitAuthMethod)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
                  <label className="block text-xs text-slate-400">Organization / Owner</label>
                  <input
                    required
                    placeholder={provider === "github" ? "my-org" : "my-ado-org"}
                    value={organization}
                    onChange={(e) => setOrganization(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">
                    {provider === "azure_devops" ? "ADO Project" : "Custom API URL (optional)"}
                  </label>
                  {provider === "azure_devops" ? (
                    <input
                      placeholder="Platform-LandingZones"
                      value={project}
                      onChange={(e) => setProject(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  ) : (
                    <input
                      placeholder="https://api.github.com"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400">
                  Access Token (encrypted AES-256-GCM server-side)
                </label>
                <input
                  type="password"
                  required
                  autoComplete="off"
                  placeholder="Paste token..."
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="submit"
                  disabled={connectGitMutation.isPending}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {connectGitMutation.isPending ? "Validating..." : "Validate & Connect Git"}
                </button>
                <button
                  type="button"
                  onClick={() => setStep("azure")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Next: Optional Azure Sub <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-6 space-y-4">
            <h2 className="text-base font-semibold text-white">
              Initialize Enterprise Repositories
            </h2>
            <p className="text-xs text-slate-400">
              Once connected, initialize the shared AVM wrapper, pipeline template, and Level 0/1
              repositories directly in your Git organization.
            </p>
            <div className="space-y-2.5">
              {coreBlueprints.map((bp) => (
                <div
                  key={bp.key}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                >
                  <div>
                    <div className="font-mono font-semibold text-white">{bp.repoName}</div>
                    <div className="text-[11px] text-slate-400">{bp.hierarchyLevel}</div>
                  </div>
                  {bp.initialized ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-300">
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
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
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

      {/* STEP 2: OPTIONAL AZURE SUBSCRIPTION & LEVEL 0 BACKEND */}
      {activeStep === "azure" && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cloud className="h-5 w-5 text-sky-400" />
              <h2 className="text-base font-semibold text-white">
                2. Azure Subscription &amp; Level 0 State Backend
              </h2>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                Optional — configure now or later
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStep("ai")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              Skip for now <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-2.5 text-xs">
            {az?.authenticated ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-200">
                  Azure CLI active: {az.account?.name} ({az.account?.id})
                </span>
              </>
            ) : (
              <>
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <span className="text-slate-300">
                  Not required to generate Terraform code or open PRs. Link a subscription when ready
                  for live Azure Level 0 bootstrap or deployments.
                </span>
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-slate-400">Tenant ID (Optional)</label>
              <input
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400">Subscription ID (Optional)</label>
              <input
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={subscriptionId}
                onChange={(e) => setSubscriptionId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400">Subscription Label</label>
              <input
                placeholder="Enterprise-Platform-Sub"
                value={subscriptionName}
                onChange={(e) => setSubscriptionName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-slate-400">Backend Storage Account</label>
              <input
                value={storageAccountName}
                onChange={(e) => setStorageAccountName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400">Primary Region</label>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>
            <label className="flex items-center gap-2 pt-5 text-xs text-slate-300">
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
              className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" /> Run Level 0 Bootstrap
            </button>
          </div>

          {(runsQuery.data?.runs.length ?? 0) > 0 && (
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <div className="text-xs font-semibold text-slate-300">Bootstrap History</div>
              {runsQuery.data!.runs.slice(0, 3).map((r) => (
                <div key={r.id} className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
                  <span className="font-mono text-sky-300">{r.stage}</span> —{" "}
                  <span className="uppercase text-emerald-300">{r.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* STEP 3: OPTIONAL AI API KEY */}
      {activeStep === "ai" && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-purple-400" />
              <h2 className="text-base font-semibold text-white">
                3. AI Provider API Key (for AI-Assisted Code Suggestions)
              </h2>
              <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                Optional
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStep("ready")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              Skip for now <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="text-xs text-slate-400">
            Standard AVM Terraform generation and Go HCL AST merging are deterministic and require{" "}
            <strong>no AI key</strong>. Add an encrypted API key below only if you want optional
            AI-assisted property recommendations in the Code Generator.
          </p>

          {aiCfg?.configured && aiCfg.config && (
            <div className="flex items-center justify-between rounded-lg border border-purple-500/40 bg-purple-500/10 px-4 py-3 text-xs">
              <div>
                <span className="font-semibold text-purple-200">
                  Active AI Provider: {aiCfg.config.provider}
                </span>
                <span className="ml-3 font-mono text-slate-300">Model: {aiCfg.config.model}</span>
              </div>
              <button
                type="button"
                onClick={() => deleteAiMutation.mutate()}
                className="inline-flex items-center gap-1 text-rose-300 hover:text-rose-200"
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
                <label className="block text-xs text-slate-400">AI Provider</label>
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
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="azure_openai">Azure OpenAI / Microsoft Foundry</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400">Model / Deployment Name</label>
                <input
                  required
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">
                  Endpoint URL {aiProvider === "azure_openai" ? "(Required)" : "(Optional)"}
                </label>
                <input
                  required={aiProvider === "azure_openai"}
                  placeholder="https://my-foundry.openai.azure.com"
                  value={aiEndpoint}
                  onChange={(e) => setAiEndpoint(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400">
                API Key (encrypted AES-256-GCM at rest)
              </label>
              <input
                type="password"
                required
                autoComplete="off"
                placeholder="Paste AI API key..."
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex gap-3 pt-1">
              <button
                type="submit"
                disabled={saveAiMutation.isPending}
                className="rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
              >
                Encrypt &amp; Save AI Key
              </button>
              <button
                type="button"
                onClick={() => setStep("ready")}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                Continue →
              </button>
            </div>
          </form>
        </section>
      )}

      {/* STEP 4: LAUNCH */}
      {activeStep === "ready" && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">Ready to Generate &amp; Deploy</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <div className="text-slate-400">Git Provider (Primary)</div>
              <div className="mt-1 font-semibold text-white">
                {activeGitConn
                  ? `${activeGitConn.provider}: ${activeGitConn.organization}`
                  : "Not connected yet"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <div className="text-slate-400">Azure Subscription (Optional)</div>
              <div className="mt-1 font-semibold text-white">
                {(az?.connections.length ?? 0) > 0 ? "Linked" : "Skipped (configure anytime)"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <div className="text-slate-400">AI Code Assist (Optional)</div>
              <div className="mt-1 font-semibold text-white">
                {aiCfg?.configured ? `${aiCfg.config?.provider} (${aiCfg.config?.model})` : "Disabled (AVM deterministic mode)"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => navigate("/workloads")}
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Generate AVM Terraform Code →
            </button>
            <button
              type="button"
              onClick={() => navigate("/ai-landing-zone")}
              className="rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500"
            >
              Configure AI Landing Zone →
            </button>
            <button
              type="button"
              onClick={() => navigate("/landing-zones")}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-200 hover:bg-slate-800"
            >
              Manage L0–L3 Repositories →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

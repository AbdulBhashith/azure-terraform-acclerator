import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CheckCircle2, Cpu, FileCode2, Network, ShieldCheck, Sparkles } from "lucide-react";
import { REGION_AZURE_LOCATIONS, type RegionalZone } from "@tfai/shared";
import { api } from "../api/client";

type TabMode = "gateway" | "agent" | "traditional";

const TAB_ITEMS: Array<{
  id: TabMode;
  label: string;
  subtitle: string;
  icon: typeof Network;
}> = [
  {
    id: "gateway",
    label: "Regional AI Gateways",
    subtitle: "APIM v2 + Token Rate Limits",
    icon: Network
  },
  {
    id: "agent",
    label: "AI Agent Landing Zone",
    subtitle: "Foundry + Agent Runtime",
    icon: Bot
  },
  {
    id: "traditional",
    label: "Traditional AI / ML",
    subtitle: "AML + Foundry + AI Search",
    icon: Cpu
  }
];

export function AiLandingZonePage() {
  const qc = useQueryClient();
  const baseId = useId();
  const baselinesQuery = useQuery({ queryKey: ["ai-baselines"], queryFn: api.getAiBaselines });
  const gitQuery = useQuery({ queryKey: ["git-connections"], queryFn: api.listGitConnections });

  const [tab, setTab] = useState<TabMode>("gateway");
  const [region, setRegion] = useState<RegionalZone>("asia");
  const [azureLocation, setAzureLocation] = useState("southeastasia");
  const [application, setApplication] = useState("terasmus");
  const [environment, setEnvironment] = useState("dev");
  const [apimSku, setApimSku] = useState("StandardV2_1");
  const [deploymentMode, setDeploymentMode] = useState<"ailz-integrated" | "standalone">(
    "ailz-integrated"
  );
  const [computeRuntime, setComputeRuntime] = useState<"container-apps" | "aks" | "foundry-hosted">(
    "container-apps"
  );
  const [traditionalPattern, setTraditionalPattern] = useState<"aiml_ptn" | "composable_avm">(
    "composable_avm"
  );
  const [failoverRegion, setFailoverRegion] = useState<string>("");
  const [approveFailover, setApproveFailover] = useState(false);

  const [previewFiles, setPreviewFiles] = useState<Record<string, string> | null>(null);
  const [selectedFile, setSelectedFile] = useState("terraform/main.tf");
  const [metaSummary, setMetaSummary] = useState<{
    repoName: string;
    stateKey: string;
    fmtOk: boolean;
  } | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const activeConnId = gitQuery.data?.connections[0]?.id;

  const gatewayPreviewMutation = useMutation({
    mutationFn: api.previewAiGateway,
    onSuccess: (res) => {
      setPreviewFiles(res.mergeResult.mergedFiles);
      const firstFile = Object.keys(res.mergeResult.mergedFiles)[0];
      if (firstFile && !res.mergeResult.mergedFiles[selectedFile]) {
        setSelectedFile(firstFile);
      }
      setMetaSummary({
        repoName: res.derivedNames.repositoryName,
        stateKey: res.derivedNames.stateKey,
        fmtOk: res.validation.terraformFmtOk
      });
      setBanner(null);
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const gatewayProvisionMutation = useMutation({
    mutationFn: api.provisionAiGateway,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Provisioned Regional AI Gateway '${res.derivedNames.repositoryName}'`
      });
      void qc.invalidateQueries({ queryKey: ["ai-baselines"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const agentMutation = useMutation({
    mutationFn: api.previewAgentLz,
    onSuccess: (res) => {
      setPreviewFiles(res.mergeResult.mergedFiles);
      const firstFile = Object.keys(res.mergeResult.mergedFiles)[0];
      if (firstFile && !res.mergeResult.mergedFiles[selectedFile]) {
        setSelectedFile(firstFile);
      }
      setMetaSummary({
        repoName: res.derivedNames.repositoryName,
        stateKey: res.derivedNames.stateKey,
        fmtOk: res.validation.terraformFmtOk
      });
      setBanner(null);
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const traditionalMutation = useMutation({
    mutationFn: api.previewTraditionalAi,
    onSuccess: (res) => {
      setPreviewFiles(res.mergeResult.mergedFiles);
      const firstFile = Object.keys(res.mergeResult.mergedFiles)[0];
      if (firstFile && !res.mergeResult.mergedFiles[selectedFile]) {
        setSelectedFile(firstFile);
      }
      setMetaSummary({
        repoName: res.derivedNames.repositoryName,
        stateKey: res.derivedNames.stateKey,
        fmtOk: res.validation.terraformFmtOk
      });
      setBanner(null);
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const isGenerating =
    gatewayPreviewMutation.isPending ||
    gatewayProvisionMutation.isPending ||
    agentMutation.isPending ||
    traditionalMutation.isPending;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-warm)]">
            <Sparkles className="h-3 w-3" aria-hidden="true" /> Microsoft AI Reference Architectures
          </div>
          <h1 className="font-editorial mt-2 text-3xl font-medium tracking-tight text-[var(--text-primary)]">
            AI Landing Zone &amp; Regional AI Gateways
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
            Pinned upstream Terraform baselines: Regional APIM AI Gateways (v1.0.3), Agent Landing
            Zones (v7.6.0), and Traditional AI/ML Workloads (avm-ptn-aiml-landing-zone 0.5.3).
          </p>
        </div>
        <div className="surface-inset px-3 py-2 text-xs">
          <span className="text-[var(--text-muted)]">Target Provider: </span>
          <span className="font-medium text-[var(--text-primary)]">
            {activeConnId
              ? `${gitQuery.data?.connections[0]?.provider} (${gitQuery.data?.connections[0]?.organization})`
              : "Local preview only"}
          </span>
        </div>
      </header>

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
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{banner.text}</span>
        </div>
      )}

      <section aria-label="Pinned upstream AI baselines" className="grid gap-3 md:grid-cols-3">
        {(baselinesQuery.data?.baselines ?? []).slice(0, 3).map((b, i) => (
          <div key={i} className="surface-card p-4 transition-colors hover:border-[var(--border-strong)]">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {String(b.name)}
              </span>
              <span
                className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--accent-purple-soft)",
                  color: "var(--accent-purple)"
                }}
              >
                {String(b.pinnedTag ?? b.pinnedVersion ?? b.branch ?? "MIT")}
              </span>
            </div>
            <div className="mt-2 truncate font-mono text-[11px] text-[var(--accent-primary)]">
              {String(b.repo)}
            </div>
          </div>
        ))}
      </section>

      <section className="surface-card overflow-hidden">
        <div
          role="tablist"
          aria-label="AI Architecture Pattern"
          className="flex flex-wrap border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2 pt-1.5"
        >
          {TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                id={`${baseId}-tab-${item.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-4 py-3 text-left transition-colors ${
                  selected
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    selected ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"
                  }`}
                  aria-hidden="true"
                />
                <span>
                  <span className="block text-xs font-semibold">{item.label}</span>
                  <span className="block text-[11px] text-[var(--text-muted)]">{item.subtitle}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div
          id={`${baseId}-panel`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${tab}`}
          className="space-y-5 p-5 sm:p-6"
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor={`${baseId}-region`}
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Enterprise Region
              </label>
              <select
                id={`${baseId}-region`}
                value={region}
                onChange={(e) => {
                  const r = e.target.value as RegionalZone;
                  setRegion(r);
                  setAzureLocation(REGION_AZURE_LOCATIONS[r][0]);
                }}
                className="input-material mt-1.5 w-full"
              >
                <option value="asia">asia</option>
                <option value="americas">americas</option>
                <option value="australia">australia</option>
              </select>
            </div>
            <div>
              <label
                htmlFor={`${baseId}-location`}
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Approved Azure Location
              </label>
              <select
                id={`${baseId}-location`}
                value={azureLocation}
                onChange={(e) => setAzureLocation(e.target.value)}
                className="input-material mt-1.5 w-full"
              >
                {REGION_AZURE_LOCATIONS[region].map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            {tab !== "gateway" && (
              <>
                <div>
                  <label
                    htmlFor={`${baseId}-app`}
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Application
                  </label>
                  <input
                    id={`${baseId}-app`}
                    value={application}
                    onChange={(e) => setApplication(e.target.value)}
                    className="input-material mt-1.5 w-full"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-env`}
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Environment
                  </label>
                  <select
                    id={`${baseId}-env`}
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                    className="input-material mt-1.5 w-full"
                  >
                    <option value="dev">dev</option>
                    <option value="uat">uat</option>
                    <option value="prd">prd</option>
                  </select>
                </div>
              </>
            )}

            {tab === "gateway" && (
              <div>
                <label
                  htmlFor={`${baseId}-sku`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  APIM Gateway SKU
                </label>
                <select
                  id={`${baseId}-sku`}
                  value={apimSku}
                  onChange={(e) => setApimSku(e.target.value)}
                  className="input-material mt-1.5 w-full"
                >
                  <option value="StandardV2_1">StandardV2_1</option>
                  <option value="PremiumV2_1">PremiumV2_1</option>
                  <option value="Developer_1">Developer_1</option>
                  <option value="Premium_1">Premium_1</option>
                </select>
              </div>
            )}
          </div>

          {tab === "agent" && (
            <div className="grid gap-4 border-t border-[var(--border-subtle)] pt-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor={`${baseId}-mode`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Topology Mode
                </label>
                <select
                  id={`${baseId}-mode`}
                  value={deploymentMode}
                  onChange={(e) =>
                    setDeploymentMode(e.target.value as "ailz-integrated" | "standalone")
                  }
                  className="input-material mt-1.5 w-full"
                >
                  <option value="ailz-integrated">ailz-integrated (Hub + Regional Gateway)</option>
                  <option value="standalone">standalone (Isolated VNet)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-runtime`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Agent Runtime
                </label>
                <select
                  id={`${baseId}-runtime`}
                  value={computeRuntime}
                  onChange={(e) =>
                    setComputeRuntime(e.target.value as "container-apps" | "aks" | "foundry-hosted")
                  }
                  className="input-material mt-1.5 w-full"
                >
                  <option value="container-apps">Azure Container Apps (AVM)</option>
                  <option value="aks">Azure Kubernetes Service (AVM)</option>
                  <option value="foundry-hosted">Foundry Hosted Agent Service</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-failover`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Optional Cross-Region Failover
                </label>
                <select
                  id={`${baseId}-failover`}
                  value={failoverRegion}
                  onChange={(e) => setFailoverRegion(e.target.value)}
                  className="input-material mt-1.5 w-full"
                >
                  <option value="">None (Strict Regional Pinning)</option>
                  {(["americas", "asia", "australia"] as RegionalZone[])
                    .filter((r) => r !== region)
                    .map((r) => (
                      <option key={r} value={r}>
                        Failover → azure-platform-ai-gateway-{r}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label
                  htmlFor={`${baseId}-approve-failover`}
                  className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]"
                >
                  <input
                    id={`${baseId}-approve-failover`}
                    type="checkbox"
                    checked={approveFailover}
                    onChange={(e) => setApproveFailover(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <span>Explicit Residency &amp; Failover Approval</span>
                </label>
              </div>
            </div>
          )}

          {tab === "traditional" && (
            <div className="grid gap-4 border-t border-[var(--border-subtle)] pt-5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${baseId}-trad-pattern`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Traditional AI Pattern
                </label>
                <select
                  id={`${baseId}-trad-pattern`}
                  value={traditionalPattern}
                  onChange={(e) =>
                    setTraditionalPattern(e.target.value as "aiml_ptn" | "composable_avm")
                  }
                  className="input-material mt-1.5 w-full"
                >
                  <option value="composable_avm">
                    Composable AVM (Azure ML + Foundry + Search)
                  </option>
                  <option value="aiml_ptn">
                    Official AVM AI/ML Pattern (avm-ptn-aiml-landing-zone 0.5.3)
                  </option>
                </select>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border-subtle)] pt-4">
            {tab === "gateway" && (
              <>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() =>
                    gatewayPreviewMutation.mutate({
                      region,
                      azureLocation,
                      environment: "prd",
                      apimSku,
                      vnetMode: "Internal",
                      tokensPerMinuteQuota: 120000,
                      approvedModels: ["gpt-4o", "gpt-4o-mini"]
                    })
                  }
                  className="btn-primary"
                >
                  {gatewayPreviewMutation.isPending
                    ? "Generating..."
                    : "Generate Regional AI Gateway Terraform"}
                </button>
                {activeConnId && (
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() =>
                      gatewayProvisionMutation.mutate({
                        region,
                        azureLocation,
                        environment: "prd",
                        apimSku,
                        gitConnectionId: activeConnId,
                        createPullRequest: true
                      })
                    }
                    className="btn-secondary"
                  >
                    {gatewayProvisionMutation.isPending
                      ? "Provisioning..."
                      : "Initialize Gateway Repo & PR"}
                  </button>
                )}
              </>
            )}
            {tab === "agent" && (
              <button
                type="button"
                disabled={isGenerating}
                onClick={() =>
                  agentMutation.mutate({
                    application,
                    region,
                    azureLocation,
                    environment,
                    deploymentMode,
                    computeRuntime,
                    primaryGatewayRegion: region,
                    failoverGatewayRegion: failoverRegion || null,
                    approveCrossRegionFailover: approveFailover,
                    crossRegionResidencyApproved: approveFailover,
                    requestedModels: ["gpt-4o"],
                    gitConnectionId: activeConnId
                  })
                }
                className="btn-primary"
              >
                {agentMutation.isPending ? "Generating..." : "Generate AI Agent Landing Zone"}
              </button>
            )}
            {tab === "traditional" && (
              <button
                type="button"
                disabled={isGenerating}
                onClick={() =>
                  traditionalMutation.mutate({
                    application,
                    workloadKind: "ai-ml",
                    pattern: traditionalPattern,
                    region,
                    azureLocation,
                    environment,
                    includeAzureMl: true,
                    includeFoundry: true,
                    includeAiSearch: true,
                    primaryGatewayRegion: region,
                    requestedModels: ["gpt-4o"],
                    gitConnectionId: activeConnId
                  })
                }
                className="btn-primary"
              >
                {traditionalMutation.isPending
                  ? "Generating..."
                  : "Generate Traditional AI Workload"}
              </button>
            )}
          </div>
        </div>
      </section>

      {previewFiles && metaSummary && (
        <section className="surface-card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-[var(--accent-success)]"
                aria-hidden="true"
              />
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {metaSummary.repoName}
              </span>
              <span
                className="rounded-md px-2 py-0.5 font-mono text-[11px]"
                style={{
                  backgroundColor: "var(--accent-purple-soft)",
                  color: "var(--accent-purple)"
                }}
              >
                {metaSummary.stateKey}
              </span>
            </div>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: metaSummary.fmtOk
                  ? "var(--accent-success-soft)"
                  : "var(--accent-warning-soft)",
                color: metaSummary.fmtOk ? "var(--accent-success)" : "var(--accent-warning)"
              }}
            >
              terraform fmt: {metaSummary.fmtOk ? "Passed" : "Check"}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Generated Terraform files">
            {Object.keys(previewFiles).map((f) => {
              const active = selectedFile === f;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedFile(f)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs transition-colors ${
                    active
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {f}
                </button>
              );
            })}
          </div>

          <pre className="code-block max-h-[28rem] overflow-auto p-4 text-xs leading-relaxed">
            <code>{previewFiles[selectedFile] ?? ""}</code>
          </pre>
        </section>
      )}
    </div>
  );
}

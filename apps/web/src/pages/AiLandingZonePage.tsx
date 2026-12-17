import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Cpu, Network, ShieldCheck } from "lucide-react";
import { REGION_AZURE_LOCATIONS, type RegionalZone } from "@tfai/shared";
import { api } from "../api/client";

type TabMode = "gateway" | "agent" | "traditional";

export function AiLandingZonePage() {
  const qc = useQueryClient();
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
      setMetaSummary({
        repoName: res.derivedNames.repositoryName,
        stateKey: res.derivedNames.stateKey,
        fmtOk: res.validation.terraformFmtOk
      });
      setBanner(null);
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          AI Landing Zone &amp; Regional AI Gateways
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Integrated Microsoft Reference Architectures: Regional APIM AI Gateways (v1.0.3), Agent
          Landing Zones (v7.6.0), and Traditional AI/ML Workloads (avm-ptn-aiml-landing-zone 0.5.3).
        </p>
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

      <div className="grid gap-3 md:grid-cols-3">
        {(baselinesQuery.data?.baselines ?? []).slice(0, 3).map((b, i) => (
          <div key={i} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">{String(b.name)}</span>
              <span className="rounded bg-purple-500/15 px-2 py-0.5 font-mono text-[10px] text-purple-300">
                {String(b.pinnedTag ?? b.pinnedVersion ?? b.branch ?? "MIT")}
              </span>
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-sky-400">
              {String(b.repo)}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("gateway")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium ${
            tab === "gateway"
              ? "bg-sky-600 text-white"
              : "border border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <Network className="h-4 w-4" /> Regional AI Gateways
        </button>
        <button
          type="button"
          onClick={() => setTab("agent")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium ${
            tab === "agent"
              ? "bg-sky-600 text-white"
              : "border border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <Bot className="h-4 w-4" /> AI Agent Landing Zone
        </button>
        <button
          type="button"
          onClick={() => setTab("traditional")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium ${
            tab === "traditional"
              ? "bg-sky-600 text-white"
              : "border border-slate-800 bg-slate-900 text-slate-400 hover:text-white"
          }`}
        >
          <Cpu className="h-4 w-4" /> Traditional AI / ML Workloads
        </button>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs text-slate-400">Enterprise Region</label>
            <select
              value={region}
              onChange={(e) => {
                const r = e.target.value as RegionalZone;
                setRegion(r);
                setAzureLocation(REGION_AZURE_LOCATIONS[r][0]);
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="asia">asia</option>
              <option value="americas">americas</option>
              <option value="australia">australia</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Approved Azure Location</label>
            <select
              value={azureLocation}
              onChange={(e) => setAzureLocation(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
                <label className="block text-xs text-slate-400">Application</label>
                <input
                  value={application}
                  onChange={(e) => setApplication(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Environment</label>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
              <label className="block text-xs text-slate-400">APIM Gateway SKU</label>
              <select
                value={apimSku}
                onChange={(e) => setApimSku(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
          <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs text-slate-400">Topology Mode</label>
              <select
                value={deploymentMode}
                onChange={(e) =>
                  setDeploymentMode(e.target.value as "ailz-integrated" | "standalone")
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="ailz-integrated">ailz-integrated (Hub + Regional Gateway)</option>
                <option value="standalone">standalone (Isolated VNet)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400">Agent Runtime</label>
              <select
                value={computeRuntime}
                onChange={(e) =>
                  setComputeRuntime(e.target.value as "container-apps" | "aks" | "foundry-hosted")
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value="container-apps">Azure Container Apps (AVM)</option>
                <option value="aks">Azure Kubernetes Service (AVM)</option>
                <option value="foundry-hosted">Foundry Hosted Agent Service</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400">
                Optional Cross-Region Failover
              </label>
              <select
                value={failoverRegion}
                onChange={(e) => setFailoverRegion(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
            <label className="flex items-center gap-2 pt-5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={approveFailover}
                onChange={(e) => setApproveFailover(e.target.checked)}
              />
              Explicit Residency &amp; Failover Approval
            </label>
          </div>
        )}

        {tab === "traditional" && (
          <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-400">Traditional AI Pattern</label>
              <select
                value={traditionalPattern}
                onChange={(e) =>
                  setTraditionalPattern(e.target.value as "aiml_ptn" | "composable_avm")
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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

        <div className="flex flex-wrap gap-3 pt-2">
          {tab === "gateway" && (
            <>
              <button
                type="button"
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
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
              >
                Generate Regional AI Gateway Terraform
              </button>
              {activeConnId && (
                <button
                  type="button"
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
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Initialize Gateway Repo &amp; PR
                </button>
              )}
            </>
          )}
          {tab === "agent" && (
            <button
              type="button"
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
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Generate AI Agent Landing Zone
            </button>
          )}
          {tab === "traditional" && (
            <button
              type="button"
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
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Generate Traditional AI Workload
            </button>
          )}
        </div>
      </section>

      {previewFiles && metaSummary && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span className="font-mono font-semibold text-white">{metaSummary.repoName}</span>
              <span className="font-mono text-purple-300">{metaSummary.stateKey}</span>
            </div>
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
              terraform fmt: {metaSummary.fmtOk ? "Passed" : "Check"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(previewFiles).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setSelectedFile(f)}
                className={`rounded px-2.5 py-1 font-mono text-xs ${
                  selectedFile === f
                    ? "bg-sky-600 text-white"
                    : "bg-slate-950 text-slate-400 hover:text-white"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
          <pre className="max-h-96 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-200">
            <code>{previewFiles[selectedFile] ?? ""}</code>
          </pre>
        </section>
      )}
    </div>
  );
}

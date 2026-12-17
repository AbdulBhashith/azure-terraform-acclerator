import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Code2, GitPullRequest, Play, Sparkles } from "lucide-react";
import {
  REGION_AZURE_LOCATIONS,
  type HierarchyLevel,
  type Level3WorkloadKind,
  type RegionalZone,
  type TerraformGenerationPreview
} from "@tfai/shared";
import { api } from "../api/client";
import { DynamicSchemaForm } from "../components/DynamicSchemaForm";
import { HclDiffPreview } from "../components/HclDiffPreview";

export function WorkloadsPage() {
  const [searchParams] = useSearchParams();
  const initialResource = searchParams.get("resource") || "aks";

  const catalogQuery = useQuery({
    queryKey: ["catalog-modules", "All", ""],
    queryFn: () => api.listCatalogModules()
  });
  const envQuery = useQuery({ queryKey: ["environments"], queryFn: api.listEnvironments });
  const gitConnQuery = useQuery({
    queryKey: ["git-connections"],
    queryFn: api.listGitConnections
  });

  const [catalogKey, setCatalogKey] = useState(initialResource);
  const [level, setLevel] = useState<Exclude<HierarchyLevel, "shared">>("level3");
  const [workloadKind, setWorkloadKind] = useState<Level3WorkloadKind>("ai-agent");
  const [application, setApplication] = useState("terasmus");
  const [region, setRegion] = useState<RegionalZone>("asia");
  const [azureLocation, setAzureLocation] = useState("southeastasia");
  const [environment, setEnvironment] = useState("dev");
  const [costCenter, setCostCenter] = useState("CC-AI-ASIA-01");
  const [sourceMode, setSourceMode] = useState<"official_avm" | "enterprise_wrapper">("official_avm");
  const [properties, setProperties] = useState<Record<string, unknown>>({});

  const [gitConnectionId, setGitConnectionId] = useState("");
  const [repositoryName, setRepositoryName] = useState("");
  const [baseBranch, setBaseBranch] = useState("main");
  const [strategy, setStrategy] = useState<"pr" | "direct_dev">("pr");

  const [preview, setPreview] = useState<TerraformGenerationPreview | null>(null);
  const [approvedConflicts, setApprovedConflicts] = useState<string[]>([]);
  const [aiPrompt, setAiPrompt] = useState("");
  const [statusBanner, setStatusBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  const aiConfigQuery = useQuery({
    queryKey: ["ai-assistant-config"],
    queryFn: api.getAiAssistantConfig
  });

  const aiSuggestMutation = useMutation({
    mutationFn: api.suggestWithAi,
    onSuccess: (res) => {
      if (res.aiEnabled && res.suggestions) {
        setProperties((prev) => ({ ...prev, ...res.suggestions }));
        setStatusBanner({ kind: "ok", text: res.rationale || "AI suggestions applied." });
      } else {
        setStatusBanner({ kind: "ok", text: res.message || "AI key not configured." });
      }
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  const modules = catalogQuery.data?.modules ?? [];
  const selectedMod = modules.find((m) => m.catalogKey === catalogKey) ?? modules[0];
  const connections = gitConnQuery.data?.connections ?? [];
  const activeConn = connections.find((c) => c.id === gitConnectionId);

  const reposQuery = useQuery({
    queryKey: ["codegen-repos", activeConn?.id, activeConn?.organization, activeConn?.project],
    queryFn: () =>
      api.listGitRepos(
        activeConn!.id,
        activeConn!.organization,
        activeConn!.project ?? undefined
      ),
    enabled: Boolean(activeConn?.id)
  });

  useEffect(() => {
    const allowed = REGION_AZURE_LOCATIONS[region];
    if (!allowed.includes(azureLocation)) {
      setAzureLocation(allowed[0]);
    }
  }, [region, azureLocation]);

  const previewMutation = useMutation({
    mutationFn: api.previewTerraform,
    onSuccess: (res) => {
      setPreview(res);
      setStatusBanner(null);
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  const commitMutation = useMutation({
    mutationFn: ({
      id,
      payload
    }: {
      id: string;
      payload: Parameters<typeof api.commitChangeset>[1];
    }) => api.commitChangeset(id, payload),
    onSuccess: (res) => {
      setStatusBanner({
        kind: "ok",
        text: `Committed to branch '${res.branch}' (${res.commitSha.slice(0, 7)})`
      });
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  function runPreview(mode: "safe_merge" | "apply_approved_updates" = "safe_merge") {
    previewMutation.mutate({
      catalogKey: selectedMod?.catalogKey ?? catalogKey,
      level,
      workloadKind,
      application,
      region,
      azureLocation,
      environment,
      costCenter,
      sourceMode,
      properties,
      gitConnectionId: gitConnectionId || undefined,
      repositoryName: repositoryName || undefined,
      baseBranch,
      organization: activeConn?.organization,
      project: activeConn?.project ?? undefined,
      resolutionMode: mode,
      approvedBlockKeys: mode === "apply_approved_updates" ? approvedConflicts : undefined
    });
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          Workload Configuration &amp; Incremental Terraform Codegen
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Select an approved AVM resource, configure environment-specific properties, inspect the
          non-destructive HCL AST diff, validate, and push via Pull Request.
        </p>
      </div>

      {statusBanner && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            statusBanner.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {statusBanner.text}
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-300">Azure Resource (AVM)</label>
            <select
              value={catalogKey}
              onChange={(e) => {
                setCatalogKey(e.target.value);
                setProperties({});
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              {modules.map((m) => (
                <option key={m.catalogKey} value={m.catalogKey}>
                  {m.category} — {m.resourceName} (v{m.pinnedVersion})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Landing Zone Level</label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as Exclude<HierarchyLevel, "shared">)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="level3">Level 3 (Workload Landing Zone)</option>
              <option value="platform_ai_gateway">Platform AI Gateway</option>
              <option value="level2">Level 2 (Regional Network)</option>
              <option value="level1">Level 1 (Governance)</option>
              <option value="level0">Level 0 (Bootstrap)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Workload Pattern</label>
            <select
              disabled={level !== "level3"}
              value={workloadKind}
              onChange={(e) => setWorkloadKind(e.target.value as Level3WorkloadKind)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white disabled:opacity-40"
            >
              <option value="ai-agent">AI Agent Landing Zone</option>
              <option value="ai-ml">Traditional AI / ML</option>
              <option value="ai-rag">AI RAG Workload</option>
              <option value="app">Standard Enterprise App</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Application Name</label>
            <input
              value={application}
              onChange={(e) => setApplication(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-5">
          <div>
            <label className="block text-xs font-medium text-slate-300">Enterprise Region</label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionalZone)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="asia">Asia</option>
              <option value="americas">Americas</option>
              <option value="australia">Australia</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Approved Azure Region</label>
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
          <div>
            <label className="block text-xs font-medium text-slate-300">Environment</label>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              {(envQuery.data?.environments ?? []).map((e) => (
                <option key={e.code} value={e.code}>
                  {e.code.toUpperCase()} — {e.displayName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Cost Center</label>
            <input
              value={costCenter}
              onChange={(e) => setCostCenter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Module Source Mode</label>
            <select
              value={sourceMode}
              onChange={(e) =>
                setSourceMode(e.target.value as "official_avm" | "enterprise_wrapper")
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="official_avm">Pinned Official AVM</option>
              <option value="enterprise_wrapper">Enterprise Wrapper Repo</option>
            </select>
          </div>
        </div>

        <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Target Git Connection (Optional for Merge Inspection)
            </label>
            <select
              value={gitConnectionId}
              onChange={(e) => {
                setGitConnectionId(e.target.value);
                setRepositoryName("");
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="">Local Preview Only</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.provider}: {c.organization}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Target Repository</label>
            <select
              disabled={!activeConn}
              value={repositoryName}
              onChange={(e) => setRepositoryName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white disabled:opacity-40"
            >
              <option value="">Select Repository...</option>
              {(reposQuery.data?.repositories ?? []).map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">Base Branch</label>
            <input
              value={baseBranch}
              onChange={(e) => setBaseBranch(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </div>
        </div>

        {selectedMod && (
          <div className="border-t border-slate-800 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-purple-500/20 bg-purple-500/5 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-purple-200">
                <Sparkles className="h-4 w-4 text-purple-400" />
                {aiConfigQuery.data?.configured ? (
                  <span>Optional AI Assist ready ({aiConfigQuery.data.config?.model})</span>
                ) : (
                  <span>
                    Optional AI Assist:{" "}
                    <Link to="/onboarding?step=ai" className="text-sky-400 underline">
                      Add AI API key
                    </Link>{" "}
                    if needed (standard AVM generation works without one).
                  </span>
                )}
              </div>
              {aiConfigQuery.data?.configured && (
                <div className="flex flex-1 min-w-64 items-center gap-2">
                  <input
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="Describe target workload (e.g. private HA cluster for AI agents)..."
                    className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={!aiPrompt.trim() || aiSuggestMutation.isPending}
                    onClick={() =>
                      aiSuggestMutation.mutate({
                        catalogKey: selectedMod.catalogKey,
                        prompt: aiPrompt,
                        environment,
                        region
                      })
                    }
                    className="rounded bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-500 disabled:opacity-40"
                  >
                    Suggest
                  </button>
                </div>
              )}
            </div>

            <DynamicSchemaForm
              fields={selectedMod.inputsSchema}
              values={properties}
              onChange={(name, value) => setProperties((prev) => ({ ...prev, [name]: value }))}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <div className="text-xs text-slate-400">
            Creates only <code className="text-emerald-300">environments/{environment}/terraform.tfvars</code>{" "}
            without touching sibling environments.
          </div>
          <button
            type="button"
            disabled={previewMutation.isPending}
            onClick={() => runPreview("safe_merge")}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Code2 className="h-4 w-4" />
            {previewMutation.isPending ? "Generating & Validating..." : "Generate & Preview AST Merge"}
          </button>
        </div>
      </section>

      {preview && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                Code Diff &amp; Validation Preview ({preview.repositoryName})
              </h2>
              <p className="text-xs text-slate-400">
                PR Title: <code className="text-sky-300">{preview.pullRequestTitle}</code>
              </p>
            </div>
            {gitConnectionId && repositoryName && (
              <div className="flex items-center gap-2">
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as "pr" | "direct_dev")}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="pr">Feature Branch + Pull Request</option>
                  <option value="direct_dev">Direct Dev Branch (non-PRD)</option>
                </select>
                <button
                  type="button"
                  disabled={
                    commitMutation.isPending ||
                    preview.mergeResult.requiresManualReview ||
                    !preview.validation.valid
                  }
                  onClick={() =>
                    commitMutation.mutate({
                      id: preview.changesetId,
                      payload: {
                        gitConnectionId,
                        organization: activeConn!.organization,
                        project: activeConn!.project ?? undefined,
                        repositoryName,
                        baseBranch,
                        strategy,
                        prTitle: preview.pullRequestTitle
                      }
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  {strategy === "pr" ? (
                    <GitPullRequest className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Confirm &amp; Push
                </button>
              </div>
            )}
          </div>

          <HclDiffPreview
            preview={preview}
            approvedConflicts={approvedConflicts}
            onToggleConflictApproval={(key) =>
              setApprovedConflicts((prev) =>
                prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
              )
            }
            onReapplyApproved={() => runPreview("apply_approved_updates")}
          />
        </section>
      )}
    </div>
  );
}

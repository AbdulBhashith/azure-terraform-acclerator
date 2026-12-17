import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Code2, GitPullRequest, Play, Sparkles } from "lucide-react";
import {
  deriveAllEnterpriseNames,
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
  const aiConfigQuery = useQuery({
    queryKey: ["ai-assistant-config"],
    queryFn: api.getAiAssistantConfig
  });

  const [catalogKey, setCatalogKey] = useState(initialResource);
  useEffect(() => {
    const r = searchParams.get("resource");
    if (r) setCatalogKey(r);
  }, [searchParams]);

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

  let liveDerived: ReturnType<typeof deriveAllEnterpriseNames> | null = null;
  try {
    liveDerived = deriveAllEnterpriseNames({
      level,
      region,
      workloadKind: level === "level3" ? workloadKind : undefined,
      application: level === "level3" ? application : undefined,
      environment
    });
  } catch {
    liveDerived = null;
  }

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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight" style={{ color: "var(--text-primary)" }}>
            Terraform Studio
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Configure an Azure Verified Module on the left; inspect AST-merged HCL diffs, policy
            checks, and Pull Request actions on the right.
          </p>
        </div>
        <button
          type="button"
          disabled={previewMutation.isPending}
          onClick={() => runPreview("safe_merge")}
          className="btn-primary"
        >
          <Code2 className="h-4 w-4" />
          {previewMutation.isPending ? "Generating & Validating..." : "Generate & Preview AST Merge"}
        </button>
      </div>

      {liveDerived && (
        <div className="surface-inset flex flex-wrap items-center gap-x-6 gap-y-1.5 px-4 py-2.5 font-mono text-xs">
          <span>
            <span style={{ color: "var(--text-muted)" }}>Repo: </span>
            <strong style={{ color: "var(--text-primary)" }}>{liveDerived.repositoryName}</strong>
          </span>
          <span>
            <span style={{ color: "var(--text-muted)" }}>Pipeline: </span>
            <span style={{ color: "var(--accent-primary)" }}>{liveDerived.pipelineName}</span>
          </span>
          <span>
            <span style={{ color: "var(--text-muted)" }}>State Key: </span>
            <span style={{ color: "var(--accent-purple)" }}>{liveDerived.stateKey}</span>
          </span>
        </div>
      )}

      {statusBanner && (
        <div
          className="surface-card px-4 py-3 text-sm"
          style={{
            borderColor:
              statusBanner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)",
            backgroundColor:
              statusBanner.kind === "ok" ? "var(--accent-success-soft)" : "var(--accent-danger-soft)",
            color: statusBanner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)"
          }}
        >
          {statusBanner.text}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left Workbench Configuration Column */}
        <section className="surface-card space-y-5 p-5 xl:col-span-5">
          <div>
            <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              1. Target Resource &amp; Scope
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Azure Resource (AVM)
                </label>
                <select
                  value={catalogKey}
                  onChange={(e) => {
                    setCatalogKey(e.target.value);
                    setProperties({});
                  }}
                  className="input-material mt-1 w-full"
                >
                  {modules.map((m) => (
                    <option key={m.catalogKey} value={m.catalogKey}>
                      {m.category} — {m.resourceName} (v{m.pinnedVersion})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Landing Zone Level
                </label>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as Exclude<HierarchyLevel, "shared">)}
                  className="input-material mt-1 w-full"
                >
                  <option value="level3">Level 3 (Workload)</option>
                  <option value="platform_ai_gateway">Platform AI Gateway</option>
                  <option value="level2">Level 2 (Regional Hub)</option>
                  <option value="level1">Level 1 (Governance)</option>
                  <option value="level0">Level 0 (Bootstrap)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Workload Kind
                </label>
                <select
                  disabled={level !== "level3"}
                  value={workloadKind}
                  onChange={(e) => setWorkloadKind(e.target.value as Level3WorkloadKind)}
                  className="input-material mt-1 w-full"
                >
                  <option value="ai-agent">AI Agent LZ</option>
                  <option value="ai-ml">Traditional AI / ML</option>
                  <option value="ai-rag">AI RAG Workload</option>
                  <option value="app">Standard App</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Application Name
                </label>
                <input
                  value={application}
                  onChange={(e) => setApplication(e.target.value)}
                  className="input-material mt-1 w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Environment
                </label>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  className="input-material mt-1 w-full"
                >
                  {(envQuery.data?.environments ?? []).map((e) => (
                    <option key={e.code} value={e.code}>
                      {e.code.toUpperCase()} — {e.displayName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Enterprise Region
                </label>
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value as RegionalZone)}
                  className="input-material mt-1 w-full"
                >
                  <option value="asia">Asia</option>
                  <option value="americas">Americas</option>
                  <option value="australia">Australia</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Azure Location
                </label>
                <select
                  value={azureLocation}
                  onChange={(e) => setAzureLocation(e.target.value)}
                  className="input-material mt-1 w-full"
                >
                  {REGION_AZURE_LOCATIONS[region].map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Cost Center
                </label>
                <input
                  value={costCenter}
                  onChange={(e) => setCostCenter(e.target.value)}
                  className="input-material mt-1 w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Module Source
                </label>
                <select
                  value={sourceMode}
                  onChange={(e) =>
                    setSourceMode(e.target.value as "official_avm" | "enterprise_wrapper")
                  }
                  className="input-material mt-1 w-full"
                >
                  <option value="official_avm">Pinned Official AVM</option>
                  <option value="enterprise_wrapper">Enterprise Wrapper Repo</option>
                </select>
              </div>
            </div>
          </div>

          <div className="border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
            <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              2. Target Git Repository (for Safe AST Merge)
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Git Connection
                </label>
                <select
                  value={gitConnectionId}
                  onChange={(e) => {
                    setGitConnectionId(e.target.value);
                    setRepositoryName("");
                  }}
                  className="input-material mt-1 w-full"
                >
                  <option value="">Local Preview</option>
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.provider}: {c.organization}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Repository
                </label>
                <select
                  disabled={!activeConn}
                  value={repositoryName}
                  onChange={(e) => setRepositoryName(e.target.value)}
                  className="input-material mt-1 w-full"
                >
                  <option value="">Select Repo...</option>
                  {(reposQuery.data?.repositories ?? []).map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Base Branch
                </label>
                <input
                  value={baseBranch}
                  onChange={(e) => setBaseBranch(e.target.value)}
                  className="input-material mt-1 w-full"
                />
              </div>
            </div>
          </div>

          {selectedMod && (
            <div className="space-y-4 border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
              <div
                className="surface-inset flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                style={{ backgroundColor: "var(--accent-purple-soft)" }}
              >
                <div className="flex items-center gap-2" style={{ color: "var(--text-primary)" }}>
                  <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent-purple)" }} />
                  {aiConfigQuery.data?.configured ? (
                    <span>AI Assist ({aiConfigQuery.data.config?.model})</span>
                  ) : (
                    <span>
                      Optional AI Assist:{" "}
                      <Link to="/onboarding?step=ai" className="underline" style={{ color: "var(--accent-primary)" }}>
                        Add AI API key
                      </Link>
                    </span>
                  )}
                </div>
                {aiConfigQuery.data?.configured && (
                  <div className="flex w-full items-center gap-2 pt-1">
                    <input
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Describe desired configuration..."
                      className="input-material flex-1"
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
                      className="btn-secondary text-xs"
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
        </section>

        {/* Right Live Output & AST Diff Canvas */}
        <section className="surface-card p-5 xl:col-span-7">
          {preview ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3" style={{ borderColor: "var(--border-subtle)" }}>
                <div>
                  <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                    AST Merge Diff &amp; Validation ({preview.repositoryName})
                  </h2>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    PR Title: <code style={{ color: "var(--accent-primary)" }}>{preview.pullRequestTitle}</code>
                  </p>
                </div>
                {gitConnectionId && repositoryName && (
                  <div className="flex items-center gap-2">
                    <select
                      value={strategy}
                      onChange={(e) => setStrategy(e.target.value as "pr" | "direct_dev")}
                      className="input-material"
                    >
                      <option value="pr">Feature Branch + PR</option>
                      <option value="direct_dev">Direct Dev Branch</option>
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
                      className="btn-primary"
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
            </div>
          ) : (
            <div className="flex min-h-96 flex-col items-center justify-center text-center">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-xl"
                style={{ backgroundColor: "var(--bg-surface-subtle)", color: "var(--accent-primary)" }}
              >
                <Code2 className="h-6 w-6" />
              </div>
              <h2 className="mt-3 text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                Ready to Synthesize AVM Terraform
              </h2>
              <p className="mt-1 max-w-md text-xs" style={{ color: "var(--text-secondary)" }}>
                Select an Azure resource and click{" "}
                <strong>Generate &amp; Preview AST Merge</strong>. Only{" "}
                <code>environments/{environment}/terraform.tfvars</code> will be created, leaving
                sibling environments and existing HCL blocks untouched.
              </p>
              <button
                type="button"
                onClick={() => runPreview("safe_merge")}
                className="btn-primary mt-4"
              >
                Generate &amp; Preview Now
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

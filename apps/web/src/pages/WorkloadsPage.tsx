import { useEffect, useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  Blocks,
  Code2,
  Columns2,
  FolderPlus,
  GitPullRequest,
  Lock,
  Maximize2,
  Play,
  SlidersHorizontal,
  Sparkles
} from "lucide-react";
import {
  deriveAllEnterpriseNames,
  REGION_AZURE_LOCATIONS,
  resolveResourceFileBase,
  type HierarchyLevel,
  type Level3WorkloadKind,
  type RegionalZone,
  type TerraformGenerationPreview
} from "@tfai/shared";
import { api } from "../api/client";
import { DynamicSchemaForm } from "../components/DynamicSchemaForm";
import { HclDiffPreview } from "../components/HclDiffPreview";

type StudioViewMode = "split" | "configure" | "code";

export function WorkloadsPage() {
  const qc = useQueryClient();
  const baseId = useId();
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

  const [viewMode, setViewMode] = useState<StudioViewMode>("split");
  const [selectedModuleType, setSelectedModuleType] = useState<"all" | "resource" | "pattern" | "utility">("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [resourceSearch, setResourceSearch] = useState("");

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
  const categories = useMemo(
    () => ["All", ...Array.from(new Set(modules.map((m) => m.category)))],
    [modules]
  );
  const filteredModules = useMemo(
    () =>
      modules.filter((m) => {
        const typeOk =
          selectedModuleType === "all" || (m.moduleType ?? "resource") === selectedModuleType;
        const catOk = selectedCategory === "All" || m.category === selectedCategory;
        const q = resourceSearch.trim().toLowerCase();
        const qOk =
          !q ||
          m.resourceName.toLowerCase().includes(q) ||
          m.catalogKey.toLowerCase().includes(q) ||
          m.avmSource.toLowerCase().includes(q);
        return typeOk && catOk && qOk;
      }),
    [modules, selectedModuleType, selectedCategory, resourceSearch]
  );

  const selectedMod = modules.find((m) => m.catalogKey === catalogKey) ?? modules[0];
  const connections = gitConnQuery.data?.connections ?? [];

  // Default cleanly to first connected Git provider if user hasn't manually cleared it
  useEffect(() => {
    if (!gitConnectionId && connections.length > 0) {
      setGitConnectionId(connections[0].id);
    }
  }, [connections, gitConnectionId]);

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

  const availableRepos = reposQuery.data?.repositories ?? [];
  const derivedRepoExists = Boolean(
    liveDerived && availableRepos.some((r) => r.name === liveDerived.repositoryName)
  );

  useEffect(() => {
    if (derivedRepoExists && liveDerived && !repositoryName) {
      setRepositoryName(liveDerived.repositoryName);
    }
  }, [derivedRepoExists, liveDerived, repositoryName]);

  const createTargetRepoMutation = useMutation({
    mutationFn: () =>
      api.createGitRepo(activeConn!.id, {
        organization: activeConn!.organization,
        project: activeConn!.project ?? undefined,
        name: liveDerived!.repositoryName,
        hierarchyLevel: level,
        region,
        enforceEnterpriseNaming: true
      }),
    onSuccess: (res) => {
      setRepositoryName(res.repository.name);
      setStatusBanner({
        kind: "ok",
        text: `Created repository '${res.repository.name}' in ${activeConn?.organization}.`
      });
      void qc.invalidateQueries({ queryKey: ["codegen-repos"] });
      void qc.invalidateQueries({ queryKey: ["landing-zone-hierarchy"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  const previewMutation = useMutation({
    mutationFn: api.previewTerraform,
    onSuccess: (res) => {
      setPreview(res);
      setStatusBanner(null);
      if (viewMode === "configure") {
        setViewMode("split");
      }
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
      void qc.invalidateQueries({ queryKey: ["pull-requests"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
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

  const fileCount = preview ? Object.keys(preview.mergeResult.mergedFiles).length : 0;

  return (
    <div className="space-y-5">
      {/* Studio Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight text-[var(--text-primary)]">
            Terraform Studio
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Select an AVM module, tune parameters cleanly, and review full-width AST-merged HCL
            before creating a PR.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Workbench View Switcher */}
          <div
            role="group"
            aria-label="Studio workspace layout"
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-1 text-xs"
          >
            <button
              type="button"
              onClick={() => setViewMode("configure")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition ${
                viewMode === "configure"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Configure
            </button>
            <button
              type="button"
              onClick={() => setViewMode("split")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition ${
                viewMode === "split"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" /> Split Studio
            </button>
            <button
              type="button"
              onClick={() => setViewMode("code")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition ${
                viewMode === "code"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" /> Code &amp; Diff
              {fileCount > 0 && (
                <span className="rounded-full bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                  {fileCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            disabled={previewMutation.isPending}
            onClick={() => runPreview("safe_merge")}
            className="btn-primary"
          >
            <Code2 className="h-4 w-4" />
            {previewMutation.isPending ? "Generating HCL..." : "Generate & Preview Code"}
          </button>
        </div>
      </header>

      {/* Top Resource & Scope Strip */}
      <section className="surface-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-0.5 text-[11px]">
              {(["all", "resource", "pattern", "utility"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSelectedModuleType(t)}
                  className={`rounded-md px-2 py-1 font-medium capitalize transition ${
                    selectedModuleType === t
                      ? "bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t === "all" ? `All (${modules.length})` : `${t}s`}
                </button>
              ))}
            </div>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  selectedCategory === cat
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          {selectedMod && (
            <div className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
              <Blocks className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>{selectedMod.avmSource}</span>
              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)]">
                v{selectedMod.pinnedVersion}
              </span>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label
              htmlFor={`${baseId}-resource`}
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Azure Resource (AVM Module)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                aria-label="Filter Azure resources"
                placeholder="Filter..."
                value={resourceSearch}
                onChange={(e) => setResourceSearch(e.target.value)}
                className="input-material w-28"
              />
              <select
                id={`${baseId}-resource`}
                value={catalogKey}
                onChange={(e) => {
                  setCatalogKey(e.target.value);
                  setProperties({});
                }}
                className="input-material min-w-0 flex-1"
              >
                {filteredModules.map((m) => (
                  <option key={m.catalogKey} value={m.catalogKey}>
                    {m.resourceName} ({m.category})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor={`${baseId}-level`}
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Landing Zone
            </label>
            <select
              id={`${baseId}-level`}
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
            <label
              htmlFor={`${baseId}-kind`}
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Workload Pattern
            </label>
            <select
              id={`${baseId}-kind`}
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
            <label
              htmlFor={`${baseId}-app`}
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Application Name
            </label>
            <input
              id={`${baseId}-app`}
              disabled={level !== "level3"}
              value={application}
              onChange={(e) => setApplication(e.target.value)}
              className="input-material mt-1 w-full"
            />
          </div>

          <div>
            <label
              htmlFor={`${baseId}-region`}
              className="block text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Region / Location
            </label>
            <div className="mt-1 flex gap-1.5">
              <select
                id={`${baseId}-region`}
                value={region}
                onChange={(e) => setRegion(e.target.value as RegionalZone)}
                className="input-material w-28"
              >
                <option value="asia">Asia</option>
                <option value="americas">Americas</option>
                <option value="australia">Australia</option>
              </select>
              <select
                aria-label="Azure Location"
                value={azureLocation}
                onChange={(e) => setAzureLocation(e.target.value)}
                className="input-material min-w-0 flex-1"
              >
                {REGION_AZURE_LOCATIONS[region].map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Environment Pills + Derived Naming Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Environment:
            </span>
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-0.5 text-xs">
              {(envQuery.data?.environments ?? []).map((e) => (
                <button
                  key={e.code}
                  type="button"
                  onClick={() => setEnvironment(e.code)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-xs font-medium uppercase transition ${
                    environment === e.code
                      ? "bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {e.requiresApproval && <Lock className="h-3 w-3 text-[var(--accent-warning)]" />}
                  {e.code}
                </button>
              ))}
            </div>
          </div>

          {liveDerived && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[11px]">
              <span>
                <span className="text-[var(--text-muted)]">Repo: </span>
                <strong className="text-[var(--text-primary)]">{liveDerived.repositoryName}</strong>
              </span>
              <span>
                <span className="text-[var(--text-muted)]">Pipeline: </span>
                <span className="text-[var(--accent-primary)]">{liveDerived.pipelineName}</span>
              </span>
              <span>
                <span className="text-[var(--text-muted)]">State: </span>
                <span className="text-[var(--accent-purple)]">{liveDerived.stateKey}</span>
              </span>
            </div>
          )}
        </div>
      </section>

      {statusBanner && (
        <div
          role={statusBanner.kind === "err" ? "alert" : "status"}
          className="surface-card px-4 py-3 text-sm"
          style={{
            borderColor:
              statusBanner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)",
            backgroundColor:
              statusBanner.kind === "ok"
                ? "var(--accent-success-soft)"
                : "var(--accent-danger-soft)",
            color: statusBanner.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)"
          }}
        >
          {statusBanner.text}
        </div>
      )}

      {/* Main Workbench Area */}
      <div
        className={
          viewMode === "split" ? "flex flex-col gap-5 xl:flex-row xl:items-start" : "space-y-5"
        }
      >
        {/* Configuration Pane */}
        {viewMode !== "code" && (
          <section
            className={`surface-card space-y-5 p-5 ${
              viewMode === "split" ? "w-full shrink-0 xl:w-[430px] 2xl:w-[460px]" : "w-full"
            }`}
          >
            {/* Target Git Repo + One-Click Create */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Target Git Repository &amp; Options
                </h2>
                {activeConn && liveDerived && !derivedRepoExists && (
                  <button
                    type="button"
                    disabled={createTargetRepoMutation.isPending}
                    onClick={() => createTargetRepoMutation.mutate()}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent-primary)] transition hover:opacity-90"
                  >
                    <FolderPlus className="h-3 w-3" />
                    {createTargetRepoMutation.isPending ? "Creating..." : "Create Target Repo"}
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-muted)]">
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
                    <option value="">Local Preview Only</option>
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.provider}: {c.organization}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                    Repository
                  </label>
                  <select
                    disabled={!activeConn}
                    value={repositoryName}
                    onChange={(e) => setRepositoryName(e.target.value)}
                    className="input-material mt-1 w-full font-mono"
                  >
                    <option value="">New / Synthetic Preview</option>
                    {availableRepos.map((r) => (
                      <option key={r.id} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                    Cost Center Tag
                  </label>
                  <input
                    value={costCenter}
                    onChange={(e) => setCostCenter(e.target.value)}
                    className="input-material mt-1 w-full font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                    Module Source &amp; Base Branch
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <select
                      aria-label="Module Source"
                      value={sourceMode}
                      onChange={(e) =>
                        setSourceMode(e.target.value as "official_avm" | "enterprise_wrapper")
                      }
                      className="input-material min-w-0 flex-1"
                    >
                      <option value="official_avm">Official AVM</option>
                      <option value="enterprise_wrapper">Enterprise Wrapper</option>
                    </select>
                    <input
                      aria-label="Base Branch"
                      value={baseBranch}
                      onChange={(e) => setBaseBranch(e.target.value)}
                      className="input-material w-20 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>

            {selectedMod && (
              <div className="space-y-4 border-t border-[var(--border-subtle)] pt-4">
                <div
                  className="surface-inset space-y-2 p-3 text-xs"
                  style={{ backgroundColor: "var(--accent-purple-soft)" }}
                >
                  <div className="flex items-center justify-between text-[var(--text-primary)]">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--accent-purple)]" />
                      {aiConfigQuery.data?.configured
                        ? `AI Assist (${aiConfigQuery.data.config?.model})`
                        : "Optional AI Property Assistant"}
                    </span>
                    {!aiConfigQuery.data?.configured && (
                      <Link
                        to="/onboarding?step=ai"
                        className="font-medium text-[var(--accent-primary)] underline"
                      >
                        Add AI key
                      </Link>
                    )}
                  </div>
                  {aiConfigQuery.data?.configured && (
                    <div className="flex items-center gap-2">
                      <input
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        placeholder="Describe architecture requirements..."
                        className="input-material min-w-0 flex-1"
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
                        className="btn-secondary shrink-0 text-xs"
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
        )}

        {/* Right Full-Width Live Output & IDE Diff Studio */}
        {viewMode !== "configure" && (
          <section className="surface-card min-w-0 flex-1 p-5">
            {preview ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      AST Merge Diff &amp; Validation ({preview.repositoryName})
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      PR Title:{" "}
                      <code className="text-[var(--accent-primary)]">
                        {preview.pullRequestTitle}
                      </code>
                    </p>
                  </div>
                  {gitConnectionId && repositoryName && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Push Strategy"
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
                        {commitMutation.isPending ? "Pushing..." : "Confirm & Push"}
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
              <div className="flex min-h-[540px] flex-col items-center justify-center p-6 text-center">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: "var(--bg-surface-subtle)",
                    color: "var(--accent-primary)"
                  }}
                >
                  <Code2 className="h-7 w-7" />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-[var(--text-primary)]">
                  Ready to Synthesize AVM Terraform
                </h2>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[var(--text-secondary)]">
                  Pick a resource above and click <strong>Generate &amp; Preview Code</strong>. Only{" "}
                  <code className="font-mono">
                    environments/{environment}/
                    {selectedMod
                      ? resolveResourceFileBase(selectedMod.catalogKey, selectedMod.tfFileBase)
                      : "resource"}
                    .tfvars
                  </code>{" "}
                  is added to your target repo (referencing{" "}
                  <code className="font-mono">azure-shared-avm-enterprise-modules</code>) — zero{" "}
                  <code className="font-mono">.tf</code> files in Level 0–3.
                </p>
                <button
                  type="button"
                  disabled={previewMutation.isPending}
                  onClick={() => runPreview("safe_merge")}
                  className="btn-primary mt-5"
                >
                  <Code2 className="h-4 w-4" />
                  {previewMutation.isPending ? "Generating..." : "Generate & Preview Now"}
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

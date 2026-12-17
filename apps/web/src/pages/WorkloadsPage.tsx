import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  Blocks,
  CheckCircle2,
  Cloud,
  Code2,
  Columns2,
  FolderPlus,
  GitPullRequest,
  Info,
  Lock,
  Maximize2,
  Play,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2
} from "lucide-react";
import {
  deriveAllEnterpriseNames,
  getAzureLocationCode,
  REGION_AZURE_LOCATIONS,
  resolveResourceFileBase,
  type GenerateBatchResourceItem,
  type HierarchyLevel,
  type Level3WorkloadKind,
  type RegionalZone,
  type ResourceDependencyBindings,
  type ResourceGroupBinding,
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
  const workflowQuery = useQuery({
    queryKey: ["workflow-state"],
    queryFn: api.getWorkflowState
  });
  const discoveredQuery = useQuery({
    queryKey: ["discovered-resources"],
    queryFn: api.getDiscoveredResources
  });
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const [showValidationErrors, setShowValidationErrors] = useState(false);

  const [rgMode, setRgMode] = useState<"create_new" | "use_existing">("create_new");
  const [customRgName, setCustomRgName] = useState("");
  const [dependencies, setDependencies] = useState<ResourceDependencyBindings>({});
  const [queuedResources, setQueuedResources] = useState<
    Array<{
      id: string;
      catalogKey: string;
      resourceName: string;
      properties: Record<string, unknown>;
    }>
  >([]);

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
  const [application, setApplication] = useState("bashith");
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
      azureLocation,
      workloadKind: level === "level3" ? workloadKind : undefined,
      application: level === "level3" ? application : undefined,
      environment
    });
  } catch {
    liveDerived = null;
  }

  const locCode = getAzureLocationCode(azureLocation) || region;
  const appSlug = application.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "app";
  const defaultNewRgName = `rg-${appSlug}-${locCode}-${environment.toLowerCase()}`;
  const effectiveRgBinding: ResourceGroupBinding = {
    mode: rgMode,
    name: customRgName.trim() || defaultNewRgName
  };

  const availableRepos = reposQuery.data?.repositories ?? [];
  const derivedRepoExists = Boolean(
    liveDerived && availableRepos.some((r) => r.name === liveDerived.repositoryName)
  );
  const effectiveRepoName = repositoryName || liveDerived?.repositoryName || "";

  // Clear stale manual repo override whenever derived repo changes cleanly
  useEffect(() => {
    if (liveDerived?.repositoryName) {
      setRepositoryName(liveDerived.repositoryName);
    }
  }, [liveDerived?.repositoryName]);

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
      void qc.invalidateQueries({ queryKey: ["discovered-resources"] });
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  const previewBatchMutation = useMutation({
    mutationFn: api.previewBatchTerraform,
    onSuccess: (res) => {
      setPreview(res);
      setStatusBanner(null);
      if (viewMode === "configure") {
        setViewMode("split");
      }
      void qc.invalidateQueries({ queryKey: ["discovered-resources"] });
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  const flociDeployMutation = useMutation({
    mutationFn: api.deployToFloci,
    onSuccess: (res) => {
      setStatusBanner({
        kind: "ok",
        text: `Deployed to Local Floci '${res.resourceGroup.name}' (${res.deployedResources.length} resource(s)). View in Floci UI (${res.flociUiUrl}).`
      });
      void qc.invalidateQueries({ queryKey: ["discovered-resources"] });
      void qc.invalidateQueries({ queryKey: ["deployments"] });
    },
    onError: (e: Error) => setStatusBanner({ kind: "err", text: e.message })
  });

  const isPreviewLoading = previewMutation.isPending || previewBatchMutation.isPending;

  const commitMutation = useMutation({
    mutationFn: ({
      id,
      payload
    }: {
      id: string;
      payload: Parameters<typeof api.commitChangeset>[1];
    }) => api.commitChangeset(id, payload),
    onSuccess: (res) => {
      confirmDialogRef.current?.close();
      const prInfo = res.pullRequest as { prNumber?: number; url?: string } | null;
      setStatusBanner({
        kind: "ok",
        text: prInfo?.prNumber
          ? `Successfully pushed branch '${res.branch}' (${res.commitSha.slice(0, 7)}) and created Pull Request #${prInfo.prNumber}.`
          : `Successfully committed to branch '${res.branch}' (${res.commitSha.slice(0, 7)}).`
      });
      void qc.invalidateQueries({ queryKey: ["pull-requests"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
    },
    onError: (e: Error) => {
      confirmDialogRef.current?.close();
      setStatusBanner({ kind: "err", text: e.message });
    }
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

  function addCurrentToBundle() {
    if (!selectedMod) return;
    setQueuedResources((prev) => {
      const idx = prev.findIndex((q) => q.catalogKey === selectedMod.catalogKey);
      const entry = {
        id: idx >= 0 ? prev[idx].id : `${selectedMod.catalogKey}-${Date.now()}`,
        catalogKey: selectedMod.catalogKey,
        resourceName: selectedMod.resourceName,
        properties: { ...properties }
      };
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = entry;
        return next;
      }
      return [...prev, entry];
    });
    setStatusBanner({
      kind: "ok",
      text: `Added '${selectedMod.resourceName}' to the PR bundle (${queuedResources.some((q) => q.catalogKey === selectedMod.catalogKey) ? queuedResources.length : queuedResources.length + 1} resource(s)).`
    });
  }

  function quickAddCompanion(companionKey: string) {
    const mod = modules.find(
      (m) => m.catalogKey === companionKey || m.avmSource.toLowerCase().includes(companionKey)
    );
    if (!mod) return;
    setQueuedResources((prev) => {
      if (prev.some((q) => q.catalogKey === mod.catalogKey)) return prev;
      return [
        ...prev,
        {
          id: `${mod.catalogKey}-${Date.now()}`,
          catalogKey: mod.catalogKey,
          resourceName: mod.resourceName,
          properties: {}
        }
      ];
    });
    setStatusBanner({
      kind: "ok",
      text: `Added companion resource '${mod.resourceName}' to PR bundle.`
    });
  }

  function runPreview(mode: "safe_merge" | "apply_approved_updates" = "safe_merge") {
    const missingRequired = (selectedMod?.inputsSchema ?? []).filter((f) => {
      if (!f.required) return false;
      const val = properties[f.name] !== undefined ? properties[f.name] : f.defaultValue;
      if (["name", "location", "resource_group_name", "parent_id"].includes(f.name)) return false;
      return val === undefined || val === null || val === "";
    });
    if (missingRequired.length > 0 && queuedResources.length === 0) {
      setShowValidationErrors(true);
      setStatusBanner({
        kind: "err",
        text: `Missing required AVM inputs: ${missingRequired.map((f) => f.label).join(", ")}`
      });
      return;
    }
    setShowValidationErrors(false);

    const activeKey = selectedMod?.catalogKey ?? catalogKey;
    const bundleItems: GenerateBatchResourceItem[] = [];
    for (const q of queuedResources) {
      bundleItems.push({
        catalogKey: q.catalogKey,
        properties: q.catalogKey === activeKey ? properties : q.properties,
        sourceMode,
        resourceGroup: effectiveRgBinding,
        dependencies
      });
    }
    if (!bundleItems.some((b) => b.catalogKey === activeKey)) {
      bundleItems.push({
        catalogKey: activeKey,
        properties,
        sourceMode,
        resourceGroup: effectiveRgBinding,
        dependencies
      });
    }

    if (bundleItems.length > 1) {
      previewBatchMutation.mutate({
        resources: bundleItems,
        level,
        workloadKind,
        application,
        region,
        azureLocation,
        environment,
        costCenter,
        resourceGroup: effectiveRgBinding,
        dependencies,
        gitConnectionId: gitConnectionId || undefined,
        repositoryName: effectiveRepoName || undefined,
        baseBranch,
        organization: activeConn?.organization,
        project: activeConn?.project ?? undefined,
        resolutionMode: mode,
        approvedBlockKeys: mode === "apply_approved_updates" ? approvedConflicts : undefined
      });
    } else {
      previewMutation.mutate({
        catalogKey: activeKey,
        level,
        workloadKind,
        application,
        region,
        azureLocation,
        environment,
        costCenter,
        sourceMode,
        resourceGroup: effectiveRgBinding,
        dependencies,
        properties,
        gitConnectionId: gitConnectionId || undefined,
        repositoryName: effectiveRepoName || undefined,
        baseBranch,
        organization: activeConn?.organization,
        project: activeConn?.project ?? undefined,
        resolutionMode: mode,
        approvedBlockKeys: mode === "apply_approved_updates" ? approvedConflicts : undefined
      });
    }
  }

  const level2Stage = workflowQuery.data?.progress.stages.find((s) => s.key === "level2");
  const level3Unlocked = level2Stage ? level2Stage.completed : true;
  const fileCount = preview ? Object.keys(preview.mergeResult.mergedFiles).length : 0;

  return (
    <div className="space-y-5">
      {!level3Unlocked && (
        <div
          role="status"
          className="surface-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
          style={{
            borderColor: "var(--accent-warning)",
            backgroundColor: "var(--accent-warning-soft)",
            color: "var(--accent-warning)"
          }}
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Sequential Governance Reminder:</strong> Complete Setup &amp; Level 0–2 first
              so this Level 3 workload inherits verified Level 1 providers and regional Level 2 hub
              networking.
            </span>
          </div>
          <Link to="/landing-zones" className="btn-secondary !min-h-[1.75rem] !px-2.5 !py-1 !text-xs">
            Complete Level 0–2 First →
          </Link>
        </div>
      )}

      <div className="surface-inset flex items-start gap-2.5 px-4 py-2.5 text-xs text-[var(--text-secondary)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
        <span>
          <strong className="text-[var(--text-primary)]">Level 3 .tfvars-Only Governance:</strong>{" "}
          Configure one or more Azure resources and bundle them into a single Pull Request—shared
          Terraform providers and version constraints stay centralized in Level 1.
        </span>
      </div>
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
            disabled={isPreviewLoading}
            onClick={() => runPreview("safe_merge")}
            className="btn-primary"
          >
            <Code2 className="h-4 w-4" />
            {isPreviewLoading
              ? "Generating HCL..."
              : queuedResources.length > 1
                ? `Generate & Preview (${queuedResources.length} Resources)`
                : "Generate & Preview Code"}
          </button>
        </div>
      </header>

      {/* Top Resource & Scope Strip */}
      <section className="surface-card p-4 space-y-4">
        <details className="text-xs">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <span>
              Filter Catalog ({filteredModules.length} of {modules.length} AVM modules shown)
            </span>
            {selectedMod && (
              <span className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                <Blocks className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                {selectedMod.avmSource} · v{selectedMod.pinnedVersion}
              </span>
            )}
          </summary>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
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
        </details>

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
                    {loc} ({getAzureLocationCode(loc).toUpperCase()})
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
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
              <span>
                <span className="text-[var(--text-muted)]">Target Repo ({locCode.toUpperCase()}): </span>
                <strong className="text-[var(--text-primary)]">{liveDerived.repositoryName}</strong>
              </span>
              {activeConn && (
                derivedRepoExists ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-sans text-[10px] font-semibold"
                    style={{
                      backgroundColor: "var(--accent-success-soft)",
                      color: "var(--accent-success)"
                    }}
                  >
                    <CheckCircle2 className="h-3 w-3" /> In Git
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={createTargetRepoMutation.isPending}
                    onClick={() => createTargetRepoMutation.mutate()}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2 py-0.5 font-sans text-[10px] font-semibold text-[var(--accent-primary)]"
                    title="Repository not found in Git yet — click to create now, or it will auto-create on PR push"
                  >
                    <FolderPlus className="h-3 w-3" />
                    {createTargetRepoMutation.isPending ? "Creating..." : "Create Repo (or auto-create on PR)"}
                  </button>
                )
              )}
              <span>
                <span className="text-[var(--text-muted)]">State: </span>
                <span className="text-[var(--accent-purple)]">{liveDerived.stateKey}</span>
              </span>
            </div>
          )}
        </div>

        {/* Always-Visible Multi-Resource PR Queue */}
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                Multi-Resource PR Queue ({queuedResources.length} queued)
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Add multiple resources below to combine all `.tfvars` files into one Pull Request.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={addCurrentToBundle}
                disabled={!selectedMod}
                className="btn-secondary !min-h-[1.75rem] !px-2.5 !py-1 !text-[11px]"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Add {selectedMod?.resourceName ?? "Resource"} to Queue
              </button>
              {queuedResources.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQueuedResources([])}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Clear Queue
                </button>
              )}
            </div>
          </div>

          {queuedResources.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              {queuedResources.map((q) => (
                <span
                  key={q.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-primary)]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCatalogKey(q.catalogKey);
                      setProperties(q.properties);
                    }}
                    className="hover:underline"
                  >
                    {q.resourceName}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${q.resourceName} from PR queue`}
                    onClick={() =>
                      setQueuedResources((prev) => prev.filter((item) => item.id !== q.id))
                    }
                    className="text-[var(--text-muted)] hover:text-[var(--accent-danger)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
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
            {/* Unified Resource Group, Dependencies & Git Settings */}
            <div className="space-y-4">
              <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    Resource Group &amp; Dependencies
                  </h2>
                  <div className="flex flex-wrap gap-1">
                    {["vnet", "avm-res-network-networksecuritygroup", "avm-res-network-networkinterface", "avm-res-network-publicipaddress"].map((depKey) => (
                      <button
                        key={depKey}
                        type="button"
                        onClick={() => quickAddCompanion(depKey)}
                        className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                      >
                        + {depKey === "vnet" ? "VNet" : depKey.includes("securitygroup") ? "NSG" : depKey.includes("interface") ? "NIC" : "Public IP"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      Resource Group Strategy
                    </label>
                    <select
                      value={rgMode}
                      onChange={(e) => {
                        const mode = e.target.value as "create_new" | "use_existing";
                        setRgMode(mode);
                        if (mode === "use_existing" && (discoveredQuery.data?.resourceGroups.length ?? 0) > 0 && !customRgName) {
                          setCustomRgName(discoveredQuery.data!.resourceGroups[0].name);
                        }
                      }}
                      className="input-material mt-1 w-full"
                    >
                      <option value="create_new">Create New Resource Group</option>
                      <option value="use_existing">Map Existing / Pipeline-Created RG</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      {rgMode === "create_new" ? "New RG Name" : "Select / Enter Existing RG"}
                    </label>
                    {rgMode === "use_existing" && (discoveredQuery.data?.resourceGroups.length ?? 0) > 0 ? (
                      <select
                        value={customRgName}
                        onChange={(e) => setCustomRgName(e.target.value)}
                        className="input-material mt-1 w-full font-mono"
                      >
                        {discoveredQuery.data!.resourceGroups.map((rg) => (
                          <option key={rg.name} value={rg.name}>
                            {rg.name} — {rg.source}
                          </option>
                        ))}
                        <option value="">Custom RG name...</option>
                      </select>
                    ) : (
                      <input
                        value={customRgName}
                        onChange={(e) => setCustomRgName(e.target.value)}
                        placeholder={defaultNewRgName}
                        className="input-material mt-1 w-full font-mono"
                      />
                    )}
                  </div>
                </div>

                {/* Dependent Networking / Security Bindings */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      Dependent VNet / Subnet (Optional)
                    </label>
                    <input
                      list={`${baseId}-vnet-list`}
                      value={dependencies.vnetName ?? ""}
                      onChange={(e) =>
                        setDependencies((prev) => ({ ...prev, vnetName: e.target.value || undefined }))
                      }
                      placeholder="Auto / hub spoke or select..."
                      className="input-material mt-1 w-full font-mono text-xs"
                    />
                    <datalist id={`${baseId}-vnet-list`}>
                      {(discoveredQuery.data?.vnets ?? []).map((v) => (
                        <option key={v} value={v} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                      Dependent NSG / NIC / Public IP (Optional)
                    </label>
                    <input
                      list={`${baseId}-nsg-list`}
                      value={dependencies.nsgName ?? ""}
                      onChange={(e) =>
                        setDependencies((prev) => ({ ...prev, nsgName: e.target.value || undefined }))
                      }
                      placeholder="e.g. nsg-workload, nic-primary..."
                      className="input-material mt-1 w-full font-mono text-xs"
                    />
                    <datalist id={`${baseId}-nsg-list`}>
                      {[
                        ...(discoveredQuery.data?.nsgs ?? []),
                        ...(discoveredQuery.data?.nics ?? []),
                        ...(discoveredQuery.data?.publicIps ?? [])
                      ].map((v) => (
                        <option key={v} value={v} />
                      ))}
                    </datalist>
                  </div>
                </div>
              </div>

              <details className="surface-inset p-3 text-xs">
                <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Advanced Options &amp; AI Assist ({activeConn ? `${activeConn.provider}: ${activeConn.organization}` : "Local Preview"} · {baseBranch})
                </summary>
                <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                        Git Connection
                      </label>
                      <select
                        value={gitConnectionId}
                        onChange={(e) => {
                          setGitConnectionId(e.target.value);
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
                        Source &amp; Base Branch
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
                          <option value="enterprise_wrapper">Wrapper</option>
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

                  {selectedMod && (
                    <div
                      className="rounded-lg border border-[var(--border-subtle)] p-3 text-xs"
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
                        <div className="mt-2 flex items-center gap-2">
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
                  )}
                </div>
              </details>
            </div>

            {selectedMod && (
              <div className="space-y-4 border-t border-[var(--border-subtle)] pt-4">
                <DynamicSchemaForm
                  fields={selectedMod.inputsSchema}
                  values={properties}
                  showValidationErrors={showValidationErrors}
                  onChange={(name, value) =>
                    setProperties((prev) => {
                      const next = { ...prev };
                      if (value === undefined) {
                        delete next[name];
                      } else {
                        next[name] = value;
                      }
                      return next;
                    })
                  }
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
                  {gitConnectionId && (
                    <div className="flex flex-wrap items-center gap-2">
                      {discoveredQuery.data?.flociReachable && (
                        <button
                          type="button"
                          disabled={flociDeployMutation.isPending}
                          onClick={() =>
                            flociDeployMutation.mutate({
                              changesetId: preview.changesetId,
                              repositoryName: effectiveRepoName || preview.repositoryName,
                              resourceGroupName: effectiveRgBinding.name,
                              location: azureLocation,
                              environment,
                              application,
                              catalogKey: selectedMod?.catalogKey ?? catalogKey
                            })
                          }
                          className="btn-secondary"
                        >
                          <Cloud className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          {flociDeployMutation.isPending ? "Deploying Floci..." : "Test on Floci"}
                        </button>
                      )}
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
                        onClick={() => confirmDialogRef.current?.showModal()}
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
                  1. Choose your application, region, and Resource Group. 2. Configure inputs (or
                  add multiple resources to the PR Queue). 3. Click{" "}
                  <strong>Generate &amp; Preview Code</strong> in the top-right bar to inspect{" "}
                  <code className="font-mono">.tfvars</code> diffs before creating a Pull Request.
                </p>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Explicit PR & Git Push Confirmation Dialog */}
      <dialog
        ref={confirmDialogRef}
        id={`${baseId}-pr-confirm`}
        aria-labelledby={`${baseId}-pr-confirm-title`}
        className="m-auto w-full max-w-lg rounded-2xl p-6"
      >
        <h2
          id={`${baseId}-pr-confirm-title`}
          className="text-lg font-semibold text-[var(--text-primary)]"
        >
          Confirm Git Push &amp; Pull Request
        </h2>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          Are you sure you want to push these changes and create a Pull Request?
        </p>

        {preview && (
          <div className="surface-inset mt-4 space-y-2 p-3.5 text-xs">
            <div>
              <span className="text-[var(--text-muted)]">Repository:</span>{" "}
              <code className="font-mono font-semibold text-[var(--text-primary)]">
                {repositoryName || preview.repositoryName}
              </code>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Strategy:</span>{" "}
              <span className="font-medium text-[var(--text-primary)]">
                {strategy === "pr"
                  ? `Feature Branch (${preview.branchName}) → ${baseBranch} PR`
                  : `Direct Commit to ${baseBranch}`}
              </span>
            </div>
            {strategy === "pr" && (
              <div>
                <span className="text-[var(--text-muted)]">PR Title:</span>{" "}
                <code className="font-mono text-[var(--accent-primary)]">
                  {preview.pullRequestTitle}
                </code>
              </div>
            )}
            <div>
              <span className="text-[var(--text-muted)]">State Key:</span>{" "}
              <code className="font-mono text-[var(--accent-purple)]">{preview.stateKey}</code>
            </div>
            <div className="pt-1">
              <div className="text-[var(--text-muted)]">Files Included:</div>
              <ul className="mt-1 list-inside list-disc font-mono text-[11px] text-[var(--text-primary)]">
                {Object.keys(preview.mergeResult.mergedFiles).map((filePath) => (
                  <li key={filePath}>{filePath}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => confirmDialogRef.current?.close()}
            className="btn-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={commitMutation.isPending || !preview || !gitConnectionId}
            onClick={() => {
              if (!preview) return;
              commitMutation.mutate({
                id: preview.changesetId,
                payload: {
                  gitConnectionId,
                  organization: activeConn!.organization,
                  project: activeConn!.project ?? undefined,
                  repositoryName: effectiveRepoName || preview.repositoryName,
                  baseBranch,
                  strategy,
                  autoCreateRepo: true,
                  prTitle: preview.pullRequestTitle
                }
              });
            }}
            className="btn-primary"
          >
            <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
            {commitMutation.isPending
              ? "Creating Pull Request..."
              : strategy === "pr"
                ? "Yes, Push & Create Pull Request"
                : "Yes, Push Direct Commit"}
          </button>
        </div>
      </dialog>
    </div>
  );
}

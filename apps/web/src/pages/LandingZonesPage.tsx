import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  FolderPlus,
  Info,
  Layers,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import type { RegionalZone, WorkflowStageKey } from "@tfai/shared";
import { api } from "../api/client";

const STAGE_TABS: Array<{ key: WorkflowStageKey; num: string; short: string }> = [
  { key: "setup", num: "0", short: "Setup & AVM" },
  { key: "level0", num: "L0", short: "Level 0 · Bootstrap" },
  { key: "level1", num: "L1", short: "Level 1 · Governance" },
  { key: "level2", num: "L2", short: "Level 2 · Regions" },
  { key: "level3", num: "L3", short: "Level 3 · Workloads" }
];

const REGION_OPTIONS: Array<{
  id: RegionalZone;
  label: string;
  locations: string;
  cidr: string;
  repoName: string;
}> = [
  {
    id: "americas",
    label: "Americas Hub",
    locations: "eastus2, westus, centralus",
    cidr: "10.10.0.0/16",
    repoName: "azure-level2-americas"
  },
  {
    id: "asia",
    label: "Asia Hub",
    locations: "southeastasia, eastasia",
    cidr: "10.20.0.0/16",
    repoName: "azure-level2-asia"
  },
  {
    id: "australia",
    label: "Australia Hub",
    locations: "australiaeast, australiasoutheast",
    cidr: "10.30.0.0/16",
    repoName: "azure-level2-australia"
  }
];

export function LandingZonesPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const baseId = useId();
  const [searchParams, setSearchParams] = useSearchParams();

  const workflowQuery = useQuery({ queryKey: ["workflow-state"], queryFn: api.getWorkflowState });
  const hierarchyQuery = useQuery({
    queryKey: ["landing-zone-hierarchy"],
    queryFn: api.getLandingZoneHierarchy
  });
  const gitQuery = useQuery({
    queryKey: ["git-connections"],
    queryFn: api.listGitConnections
  });

  const progress = workflowQuery.data?.progress;
  const stages = progress?.stages ?? [];
  const stageMap = new Map(stages.map((s) => [s.key, s]));

  const urlStage = searchParams.get("stage") as WorkflowStageKey | null;
  const defaultStage: WorkflowStageKey =
    progress?.currentStage && progress.currentStage !== "setup"
      ? progress.currentStage
      : "level0";
  const [activeStage, setActiveStage] = useState<WorkflowStageKey>(urlStage || defaultStage);

  useEffect(() => {
    if (urlStage && ["setup", "level0", "level1", "level2", "level3"].includes(urlStage)) {
      setActiveStage(urlStage);
    } else if (progress?.currentStage && progress.currentStage !== "setup") {
      setActiveStage(progress.currentStage);
    }
  }, [urlStage, progress?.currentStage]);

  const selectStage = (k: WorkflowStageKey) => {
    if (k === "setup") {
      navigate("/onboarding");
      return;
    }
    setActiveStage(k);
    setSearchParams({ stage: k });
  };

  const [selectedConnId, setSelectedConnId] = useState("");
  const [storageAccountName, setStorageAccountName] = useState("sttfstateentl0global01");
  const [federatedSubject, setFederatedSubject] = useState(
    "repo:enterprise/azure-level0-bootstrap:ref:refs/heads/main"
  );
  const [selectedRegions, setSelectedRegions] = useState<RegionalZone[]>(["asia"]);
  const [includeAiGateways, setIncludeAiGateways] = useState(false);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (progress?.selectedLevel2Regions && progress.selectedLevel2Regions.length > 0) {
      setSelectedRegions(progress.selectedLevel2Regions);
    }
  }, [progress?.selectedLevel2Regions]);

  const connections = gitQuery.data?.connections ?? [];
  const activeConn = connections.find((c) => c.id === selectedConnId) ?? connections[0];
  const activeConnId = activeConn?.id ?? "";

  const completeStageMutation = useMutation({
    mutationFn: ({
      stage,
      payload
    }: {
      stage: WorkflowStageKey;
      payload?: Record<string, unknown>;
    }) => api.completeWorkflowStage(stage, payload),
    onSuccess: (res, vars) => {
      const repoSummary =
        res.provisioned.length > 0
          ? ` Repositories ready: ${res.provisioned.map((p) => p.repository).join(", ")}.`
          : "";
      setBanner({
        kind: "ok",
        text: `${vars.stage.toUpperCase()} governance stage completed.${repoSummary}`
      });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
      void qc.invalidateQueries({ queryKey: ["landing-zone-hierarchy"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });

      if (vars.stage === "level0") selectStage("level1");
      if (vars.stage === "level1") selectStage("level2");
      if (vars.stage === "level2") selectStage("level3");
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const resetMutation = useMutation({
    mutationFn: api.resetWorkflow,
    onSuccess: () => {
      setBanner({
        kind: "ok",
        text: "Guided Level 0–3 workflow progression reset cleanly. Repositories remain intact."
      });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
      selectStage("level0");
    }
  });

  const provisionSingleMutation = useMutation({
    mutationFn: api.provisionBlueprintRepo,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Initialized '${res.repository.name}' (${res.changedFilesCount} files committed).`
      });
      void qc.invalidateQueries({ queryKey: ["landing-zone-hierarchy"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const toggleRegion = (reg: RegionalZone) => {
    setSelectedRegions((prev) =>
      prev.includes(reg)
        ? prev.length > 1
          ? prev.filter((r) => r !== reg)
          : prev
        : [...prev, reg]
    );
  };

  const blueprints = hierarchyQuery.data?.blueprints ?? [];
  const activeStageInfo = stageMap.get(activeStage);

  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight text-[var(--text-primary)]">
            Sequential Landing Zone Provisioning (L0 → L3)
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
            Each Azure Cloud Adoption Framework (CAF) level builds on the previous stage. Complete
            Setup &amp; AVM Modules, then progress cleanly through Level 0, Level 1, Level 2, and
            Level 3.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[15rem]">
            <label
              htmlFor={`${baseId}-git-conn`}
              className="block text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
            >
              Target Git Connection
            </label>
            <select
              id={`${baseId}-git-conn`}
              value={activeConnId}
              onChange={(e) => setSelectedConnId(e.target.value)}
              className="input-material mt-1 w-full"
            >
              <option value="">Select Git Connection...</option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.provider}: {c.organization}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => resetMutation.mutate()}
            disabled={resetMutation.isPending}
            className="btn-secondary text-xs"
            title="Re-walk L0–L3 progression without deleting repositories"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Re-walk Sequence
          </button>
        </div>
      </header>

      {/* Sequential 5-Stage Progress Stepper */}
      <nav aria-label="Infrastructure Governance Stages" className="grid gap-2.5 sm:grid-cols-5">
        {STAGE_TABS.map((t) => {
          const st = stageMap.get(t.key);
          const unlocked = st ? st.unlocked : t.key === "setup";
          const completed = st ? st.completed : false;
          const isSelected = activeStage === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => selectStage(t.key)}
              className="surface-card flex items-center justify-between gap-2 px-3.5 py-3 text-left text-xs transition"
              style={
                isSelected
                  ? {
                      borderColor: "var(--accent-primary)",
                      backgroundColor: "var(--accent-primary-soft)"
                    }
                  : !unlocked
                    ? { opacity: 0.65 }
                    : undefined
              }
            >
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                  {t.num}
                </div>
                <div className="truncate font-semibold text-[var(--text-primary)]">{t.short}</div>
              </div>
              {completed ? (
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-[var(--accent-success)]"
                  aria-label="Completed"
                />
              ) : !unlocked ? (
                <Lock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-label="Locked" />
              ) : (
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </nav>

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

      {/* Stage Locked Notice */}
      {activeStageInfo && !activeStageInfo.unlocked && (
        <section className="surface-card space-y-4 p-7 text-center">
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl"
            style={{
              backgroundColor: "var(--bg-surface-subtle)",
              color: "var(--text-muted)"
            }}
          >
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            {activeStageInfo.title} is Locked
          </h2>
          <p className="mx-auto max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
            Complete previous stages in order first so your downstream networking and `.tfvars`
            configurations inherit verified Level 0 backend foundations and Level 1 centralized
            governance.
          </p>
          <div>
            <button
              type="button"
              onClick={() =>
                progress?.currentStage === "setup"
                  ? navigate("/onboarding")
                  : selectStage(progress?.currentStage ?? "level0")
              }
              className="btn-primary text-xs"
            >
              Go to Next Unlocked Stage →
            </button>
          </div>
        </section>
      )}

      {/* LEVEL 0: Initial Governance Setup */}
      {activeStage === "level0" && activeStageInfo?.unlocked && (
        <section className="surface-card space-y-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--accent-warm-soft)",
                  color: "var(--accent-warm)"
                }}
              >
                Stage 1 of 4 · Foundation
              </span>
              <h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                Level 0 – Initial Governance &amp; Remote State Setup
              </h2>
            </div>
            {activeStageInfo.completed && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--accent-success-soft)",
                  color: "var(--accent-success)"
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Level 0 Completed
              </span>
            )}
          </div>

          <div className="surface-inset flex items-start gap-3 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <div>
              <strong className="text-[var(--text-primary)]">Why Level 0 comes first:</strong>{" "}
              Level 0 initializes <code className="font-mono">azure-level0-bootstrap</code>—the
              enterprise foundation holding remote Terraform state Storage Account config, Azure Key
              Vault, Log Analytics, and Workload Identity Federation (OIDC). No Azure subscription is
              required to generate and review the Level 0 repository.
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor={`${baseId}-l0-sa`}
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Remote State Storage Account Name
              </label>
              <input
                id={`${baseId}-l0-sa`}
                value={storageAccountName}
                onChange={(e) => setStorageAccountName(e.target.value)}
                className="input-material mt-1.5 w-full font-mono"
              />
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Globally unique lowercase Azure Storage Account used for all L0–L3 `.tfstate` keys.
              </p>
            </div>
            <div>
              <label
                htmlFor={`${baseId}-l0-sub`}
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Workload Identity Federated Subject
              </label>
              <input
                id={`${baseId}-l0-sub`}
                value={federatedSubject}
                onChange={(e) => setFederatedSubject(e.target.value)}
                className="input-material mt-1.5 w-full font-mono"
              />
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Passwordless OIDC trust subject for GitHub Actions / Azure DevOps Pipelines.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <span className="font-mono text-xs text-[var(--text-muted)]">
              Repo: azure-level0-bootstrap · State Key: level0/bootstrap/terraform.tfstate
            </span>
            <button
              type="button"
              disabled={completeStageMutation.isPending}
              onClick={() =>
                completeStageMutation.mutate({
                  stage: "level0",
                  payload: {
                    gitConnectionId: activeConnId || undefined,
                    organization: activeConn?.organization,
                    project: activeConn?.project ?? undefined,
                    provisionRepos: Boolean(activeConnId),
                    storageAccountName,
                    federatedSubject
                  }
                })
              }
              className="btn-primary"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              {completeStageMutation.isPending
                ? "Initializing Level 0..."
                : "Initialize & Complete Level 0 →"}
            </button>
          </div>
        </section>
      )}

      {/* LEVEL 1: Centralized Governance, Providers & Versions */}
      {activeStage === "level1" && activeStageInfo?.unlocked && (
        <section className="surface-card space-y-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--accent-primary-soft)",
                  color: "var(--accent-primary)"
                }}
              >
                Stage 2 of 4 · Centralized Shared Governance
              </span>
              <h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                Level 1 – Governance, Centralized Providers &amp; Policies
              </h2>
            </div>
            {activeStageInfo.completed && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--accent-success-soft)",
                  color: "var(--accent-success)"
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Level 1 Completed
              </span>
            )}
          </div>

          <div className="surface-inset flex items-start gap-3 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <div>
              <strong className="text-[var(--text-primary)]">
                Why Level 1 centralizes providers &amp; versions:
              </strong>{" "}
              All shared Terraform governance configurations—including{" "}
              <code className="font-mono">versions.tf</code>,{" "}
              <code className="font-mono">providers.tf</code>,{" "}
              <code className="font-mono">policies/*.yaml</code>, and{" "}
              <code className="font-mono">rbac/role_assignments.yaml</code>—are maintained once in
              Level 1. Downstream Level 2 and Level 3 repositories contain{" "}
              <strong>only `.tfvars`</strong> and never duplicate provider or version constraints.
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="surface-inset p-4">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Centralized Terraform Version &amp; Providers (stacks/level1/)
              </div>
              <pre className="code-block mt-2.5 overflow-x-auto p-3 font-mono text-[11px] leading-relaxed">
{`terraform {
  required_version = ">= 1.13.0, < 2.0.0"
  backend "azurerm" { use_azuread_auth = true }
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "= 4.81.0" }
    azapi   = { source = "Azure/azapi",       version = "= 2.13.0" }
  }
}

provider "azurerm" { features { key_vault { purge_soft_delete_on_destroy = false } } }
provider "azapi" {}`}
              </pre>
            </div>

            <div className="surface-inset p-4">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                YAML Governance Policies &amp; RBAC (azure-level1-governance)
              </div>
              <pre className="code-block mt-2.5 overflow-x-auto p-3 font-mono text-[11px] leading-relaxed">
{`policies/
  ai_governance_policies.yaml   # Approved regions, models & private endpoints
  security_baseline_policies.yaml # TLS 1.2, purge protection, no public blob
rbac/
  role_assignments.yaml         # Management group Owner / Contributor / Reader
governance/
  terraform_governance.yaml     # Central L1->L3 inheritance manifest`}
              </pre>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <span className="font-mono text-xs text-[var(--text-muted)]">
              Repo: azure-level1-governance · State Key: level1/governance/terraform.tfstate
            </span>
            <button
              type="button"
              disabled={completeStageMutation.isPending}
              onClick={() =>
                completeStageMutation.mutate({
                  stage: "level1",
                  payload: {
                    gitConnectionId: activeConnId || undefined,
                    organization: activeConn?.organization,
                    project: activeConn?.project ?? undefined,
                    provisionRepos: Boolean(activeConnId)
                  }
                })
              }
              className="btn-primary"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {completeStageMutation.isPending
                ? "Initializing Level 1..."
                : "Initialize & Complete Level 1 →"}
            </button>
          </div>
        </section>
      )}

      {/* LEVEL 2: Azure Region Selection & Hub-and-Spoke Generation */}
      {activeStage === "level2" && activeStageInfo?.unlocked && (
        <section className="surface-card space-y-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--accent-primary-soft)",
                  color: "var(--accent-primary)"
                }}
              >
                Stage 3 of 4 · Regional Network Hubs
              </span>
              <h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                Level 2 – Select Azure Regions &amp; Generate Hub-and-Spoke Architecture
              </h2>
            </div>
            {activeStageInfo.completed && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                style={{
                  backgroundColor: "var(--accent-success-soft)",
                  color: "var(--accent-success)"
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Level 2 Completed
              </span>
            )}
          </div>

          <div className="surface-inset flex items-start gap-3 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <div>
              <strong className="text-[var(--text-primary)]">Regional isolation:</strong> Select
              only the Azure geographies your organization needs right now. Each selected region
              generates its own Hub &amp; Spoke repository (<code className="font-mono">azure-level2-&lt;region&gt;</code>)
              with non-overlapping CIDR space, Azure Firewall, Private DNS, and an isolated remote
              state key.
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {REGION_OPTIONS.map((reg) => {
              const checked = selectedRegions.includes(reg.id);
              return (
                <label
                  key={reg.id}
                  className="surface-inset flex cursor-pointer items-start gap-3 p-4 text-xs transition"
                  style={
                    checked
                      ? {
                          borderColor: "var(--accent-primary)",
                          backgroundColor: "var(--bg-surface)"
                        }
                      : undefined
                  }
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRegion(reg.id)}
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{reg.label}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--accent-primary)]">
                      {reg.repoName}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                      CIDR: <code className="font-mono">{reg.cidr}</code> · {reg.locations}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          <label className="surface-inset flex cursor-pointer items-center gap-2.5 p-3.5 text-xs">
            <input
              type="checkbox"
              checked={includeAiGateways}
              onChange={(e) => setIncludeAiGateways(e.target.checked)}
              className="h-4 w-4"
            />
            <span className="text-[var(--text-primary)]">
              Also generate shared Regional AI Gateway repositories (
              <code className="font-mono">azure-platform-ai-gateway-&lt;region&gt;</code>) for the
              selected regions
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <span className="font-mono text-xs text-[var(--text-muted)]">
              Selected regions: {selectedRegions.join(", ")}
            </span>
            <button
              type="button"
              disabled={completeStageMutation.isPending || selectedRegions.length === 0}
              onClick={() =>
                completeStageMutation.mutate({
                  stage: "level2",
                  payload: {
                    gitConnectionId: activeConnId || undefined,
                    organization: activeConn?.organization,
                    project: activeConn?.project ?? undefined,
                    provisionRepos: Boolean(activeConnId),
                    regions: selectedRegions,
                    includeAiGateways
                  }
                })
              }
              className="btn-primary"
            >
              <Layers className="h-4 w-4" aria-hidden="true" />
              {completeStageMutation.isPending
                ? "Generating Level 2 Hub & Spoke..."
                : `Generate Level 2 Hub & Spoke (${selectedRegions.length}) →`}
            </button>
          </div>
        </section>
      )}

      {/* LEVEL 3: Unlocked Readiness Card */}
      {activeStage === "level3" && activeStageInfo?.unlocked && (
        <section className="surface-card space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: "var(--accent-success-soft)",
                  color: "var(--accent-success)"
                }}
              >
                Stage 4 of 4 · Unlocked
              </span>
              <h2 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                Level 3 – Workload &amp; Resource Configuration Ready
              </h2>
            </div>
            <Link to="/workloads" className="btn-primary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Open Level 3 Workload Studio →
            </Link>
          </div>

          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Level 0, Level 1 centralized governance, and Level 2 Hub &amp; Spoke repositories are
            complete. Launch Terraform Studio to configure resource-specific{" "}
            <code className="font-mono">.tfvars</code> files—all Terraform providers and version
            constraints remain centralized in Level 1.
          </p>
        </section>
      )}

      {/* Repository Inventory Reference */}
      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2 pb-4">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Enterprise Repository Inventory
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {blueprints.filter((b) => b.initialized).length} of {blueprints.length} initialized
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {blueprints.map((bp) => (
            <div key={bp.key} className="surface-inset flex items-start justify-between gap-3 p-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                    {bp.repoName}
                  </span>
                  <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                    {bp.hierarchyLevel}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{bp.purpose}</p>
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
                <button
                  type="button"
                  disabled={!activeConnId || provisionSingleMutation.isPending}
                  onClick={() =>
                    provisionSingleMutation.mutate({
                      gitConnectionId: activeConnId,
                      blueprintKey: bp.key
                    })
                  }
                  className="btn-secondary !min-h-[1.75rem] !px-2.5 !py-1 !text-[11px]"
                >
                  Sync Repo
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

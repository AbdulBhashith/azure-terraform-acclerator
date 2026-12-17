import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Cloud, ExternalLink, Eye, Lock, Play, Rocket, Terminal } from "lucide-react";
import type { HierarchyLevel, Level3WorkloadKind, RegionalZone } from "@tfai/shared";
import { api } from "../api/client";

export function DeploymentsPage() {
  const qc = useQueryClient();
  const baseId = useId();
  const gitQuery = useQuery({ queryKey: ["git-connections"], queryFn: api.listGitConnections });
  const depQuery = useQuery({ queryKey: ["deployments"], queryFn: api.listDeployments });
  const envQuery = useQuery({ queryKey: ["environments"], queryFn: api.listEnvironments });
  const flociQuery = useQuery({ queryKey: ["floci-status"], queryFn: api.getFlociStatus });

  const adoConnections = (gitQuery.data?.connections ?? []).filter(
    (c) => c.provider === "azure_devops"
  );
  const [gitConnectionId, setGitConnectionId] = useState("");
  const activeConn = adoConnections.find((c) => c.id === gitConnectionId) ?? adoConnections[0];

  const [level, setLevel] = useState<Exclude<HierarchyLevel, "shared">>("level3");
  const [workloadKind, setWorkloadKind] = useState<Level3WorkloadKind>("ai-agent");
  const [application, setApplication] = useState("bashith");
  const [region, setRegion] = useState<RegionalZone>("asia");
  const [environment, setEnvironment] = useState("prd");
  const [repositoryName, setRepositoryName] = useState("azure-level3-ai-agent-bashith-sea");
  const [branch, setBranch] = useState("main");

  const [previewYaml, setPreviewYaml] = useState<string | null>(null);
  const [logsView, setLogsView] = useState<{
    timeline: Array<{ id: string; name: string; state: string; result: string | null }>;
    logs: Array<{ stageName: string; text: string }>;
  } | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const previewMutation = useMutation({
    mutationFn: api.previewPipelineYaml,
    onSuccess: (res) => {
      setPreviewYaml(res.yamlContent);
      setBanner(null);
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const triggerMutation = useMutation({
    mutationFn: api.triggerPipeline,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Triggered ${res.pipelineName} (env=${environment}, VG=${res.variableGroupName}, stateKey=${res.stateKey})`
      });
      void qc.invalidateQueries({ queryKey: ["deployments"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const flociDeployMutation = useMutation({
    mutationFn: api.deployToFloci,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Floci Local Pipeline '${res.pipelineName}' succeeded: provisioned RG '${res.resourceGroup.name}' & ${res.deployedResources.length} resource(s).`
      });
      setLogsView({
        timeline: res.stageLogs.map((s, idx) => ({
          id: String(idx + 1),
          name: s.stageName,
          state: "completed",
          result: "succeeded"
        })),
        logs: res.stageLogs
      });
      void qc.invalidateQueries({ queryKey: ["deployments"] });
      void qc.invalidateQueries({ queryKey: ["floci-status"] });
      void qc.invalidateQueries({ queryKey: ["discovered-resources"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const floci = flociQuery.data?.floci;

  const deployments = depQuery.data?.deployments ?? [];

  return (
    <div className="space-y-8">
      <header className="border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-editorial text-3xl font-medium tracking-tight text-[var(--text-primary)]">
          Azure DevOps Pipelines &amp; Deployments
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
          Generate centralized 13-stage YAML pipelines, trigger environment deployments, enforce
          production approvals, and stream stage execution logs.
        </p>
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

      <section className="surface-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Local Floci Azure Emulator Testbed
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {floci?.reachable
                  ? `Connected to ${floci.endpoint} (v${floci.version ?? "0.18.0"}) · ${floci.resourceGroups.length} Resource Group(s) live.`
                  : "Floci container offline — start 'floci-az' on port 4577 to test local ARM & pipeline runs."}
              </p>
            </div>
          </div>
          {floci?.reachable && (
            <a
              href={floci.uiUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary text-xs"
            >
              Open Floci Explorer <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
        {floci?.reachable && floci.resourceGroups.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {floci.resourceGroups.map((rg) => (
              <span
                key={rg.name}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
              >
                {rg.name} ({rg.location})
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card space-y-5 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor={`${baseId}-ado-conn`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Azure DevOps Connection
            </label>
            <select
              id={`${baseId}-ado-conn`}
              value={activeConn?.id ?? ""}
              onChange={(e) => setGitConnectionId(e.target.value)}
              className="input-material mt-1.5 w-full"
            >
              <option value="">Select ADO Connection...</option>
              {adoConnections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.organization} {c.project ? `/ ${c.project}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`${baseId}-level`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Level
            </label>
            <select
              id={`${baseId}-level`}
              value={level}
              onChange={(e) => setLevel(e.target.value as Exclude<HierarchyLevel, "shared">)}
              className="input-material mt-1.5 w-full"
            >
              <option value="level3">Level 3 (Workload)</option>
              <option value="platform_ai_gateway">Platform AI Gateway</option>
              <option value="level2">Level 2 (Regional)</option>
              <option value="level1">Level 1 (Governance)</option>
              <option value="level0">Level 0 (Bootstrap)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={`${baseId}-kind`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Workload Kind
            </label>
            <select
              id={`${baseId}-kind`}
              disabled={level !== "level3"}
              value={workloadKind}
              onChange={(e) => setWorkloadKind(e.target.value as Level3WorkloadKind)}
              className="input-material mt-1.5 w-full"
            >
              <option value="ai-agent">ai-agent</option>
              <option value="ai-ml">ai-ml</option>
              <option value="ai-rag">ai-rag</option>
              <option value="app">app</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={`${baseId}-app`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Application
            </label>
            <input
              id={`${baseId}-app`}
              disabled={level !== "level3"}
              value={application}
              onChange={(e) => setApplication(e.target.value)}
              className="input-material mt-1.5 w-full"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor={`${baseId}-region`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Region
            </label>
            <select
              id={`${baseId}-region`}
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionalZone)}
              className="input-material mt-1.5 w-full"
            >
              <option value="asia">asia</option>
              <option value="americas">americas</option>
              <option value="australia">australia</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={`${baseId}-env`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Target Environment
            </label>
            <select
              id={`${baseId}-env`}
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
              className="input-material mt-1.5 w-full"
            >
              {(envQuery.data?.environments ?? []).map((e) => (
                <option key={e.code} value={e.code}>
                  {e.code} {e.requiresApproval ? "(Approval Required)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`${baseId}-repo`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Repository Name
            </label>
            <input
              id={`${baseId}-repo`}
              value={repositoryName}
              onChange={(e) => setRepositoryName(e.target.value)}
              className="input-material mt-1.5 w-full font-mono"
            />
          </div>
          <div>
            <label
              htmlFor={`${baseId}-branch`}
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Branch
            </label>
            <input
              id={`${baseId}-branch`}
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="input-material mt-1.5 w-full font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-2 text-xs text-[var(--accent-warning)]">
            {environment === "prd" && (
              <>
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Production approval gate is enforced and cannot be bypassed.</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={previewMutation.isPending}
              onClick={() =>
                previewMutation.mutate({
                  level,
                  region,
                  workloadKind: level === "level3" ? workloadKind : undefined,
                  application: level === "level3" ? application : undefined,
                  environments: (envQuery.data?.environments ?? []).map((e) => e.code)
                })
              }
              className="btn-secondary"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              {previewMutation.isPending ? "Generating YAML..." : "Preview Pipeline YAML"}
            </button>
            <button
              type="button"
              disabled={!floci?.reachable || flociDeployMutation.isPending}
              onClick={() =>
                flociDeployMutation.mutate({
                  repositoryName,
                  location: region === "americas" ? "eastus2" : region === "asia" ? "southeastasia" : "australiaeast",
                  environment,
                  application,
                  catalogKey: "aks"
                })
              }
              className="btn-secondary"
              title="Run local pipeline validation and ARM Resource Group deployment in Floci container"
            >
              <Cloud className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              {flociDeployMutation.isPending
                ? "Deploying to Floci..."
                : "Test Pipeline on Local Floci"}
            </button>
            <button
              type="button"
              disabled={!activeConn || triggerMutation.isPending}
              onClick={() =>
                triggerMutation.mutate({
                  gitConnectionId: activeConn!.id,
                  repositoryId: repositoryName,
                  repositoryName,
                  level,
                  region,
                  workloadKind: level === "level3" ? workloadKind : undefined,
                  application: level === "level3" ? application : undefined,
                  environment,
                  branch
                })
              }
              className="btn-primary"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {triggerMutation.isPending ? "Triggering..." : "Trigger Pipeline"}
            </button>
          </div>
        </div>

        {previewYaml && (
          <pre className="code-block max-h-80 overflow-auto p-4 text-xs leading-relaxed">
            <code>{previewYaml}</code>
          </pre>
        )}
      </section>

      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Rocket className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Deployment History
            </h2>
          </div>
          <span className="tabular-nums text-xs text-[var(--text-muted)]">
            {deployments.length} runs
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">
              Pipeline deployment runs with target environments, Terraform state keys, and logs
            </caption>
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <tr>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Pipeline
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Env
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  State Key
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Status
                </th>
                <th scope="col" className="py-2.5 font-medium">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {deployments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                    No pipeline runs recorded yet.
                  </td>
                </tr>
              ) : (
                deployments.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 pr-4 font-mono font-medium text-[var(--text-primary)]">
                      {d.pipelineName}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className="inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor: "var(--accent-primary-soft)",
                          color: "var(--accent-primary)"
                        }}
                      >
                        {d.environmentCode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[var(--accent-purple)]">
                      {d.stateKey}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className="inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor: "var(--accent-warning-soft)",
                          color: "var(--accent-warning)"
                        }}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td className="py-2.5">
                      {activeConn && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await api.getDeploymentLogs(d.id, activeConn.id);
                              setLogsView({ timeline: res.timeline, logs: res.logs });
                            } catch (err) {
                              setBanner({ kind: "err", text: (err as Error).message });
                            }
                          }}
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          <Terminal className="h-3.5 w-3.5" aria-hidden="true" /> Logs
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {logsView && (
          <div className="surface-inset mt-5 space-y-3 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-[var(--text-primary)]">
                Pipeline Stage Timeline &amp; Logs
              </h3>
              <button
                type="button"
                onClick={() => setLogsView(null)}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Close logs
              </button>
            </div>
            {logsView.timeline.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {logsView.timeline.map((step) => (
                  <span
                    key={step.id}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)]"
                  >
                    {step.name}: {step.result ?? step.state}
                  </span>
                ))}
              </div>
            )}
            <div className="space-y-2.5">
              {logsView.logs.map((l) => (
                <div key={l.stageName} className="surface-card overflow-hidden p-3">
                  <div className="mb-2 font-mono text-xs font-semibold text-[var(--accent-primary)]">
                    {l.stageName}
                  </div>
                  <pre className="code-block max-h-60 overflow-auto p-3 text-[11px] leading-relaxed whitespace-pre-wrap">
                    {l.text}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

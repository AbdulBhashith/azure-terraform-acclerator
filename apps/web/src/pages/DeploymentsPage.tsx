import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Lock, Play, Rocket, Terminal } from "lucide-react";
import type { HierarchyLevel, Level3WorkloadKind, RegionalZone } from "@tfai/shared";
import { api } from "../api/client";

export function DeploymentsPage() {
  const qc = useQueryClient();
  const gitQuery = useQuery({ queryKey: ["git-connections"], queryFn: api.listGitConnections });
  const depQuery = useQuery({ queryKey: ["deployments"], queryFn: api.listDeployments });
  const envQuery = useQuery({ queryKey: ["environments"], queryFn: api.listEnvironments });

  const adoConnections = (gitQuery.data?.connections ?? []).filter(
    (c) => c.provider === "azure_devops"
  );
  const [gitConnectionId, setGitConnectionId] = useState("");
  const activeConn = adoConnections.find((c) => c.id === gitConnectionId) ?? adoConnections[0];

  const [level, setLevel] = useState<Exclude<HierarchyLevel, "shared">>("level3");
  const [workloadKind, setWorkloadKind] = useState<Level3WorkloadKind>("ai-agent");
  const [application, setApplication] = useState("terasmus");
  const [region, setRegion] = useState<RegionalZone>("asia");
  const [environment, setEnvironment] = useState("prd");
  const [repositoryName, setRepositoryName] = useState("azure-level3-ai-agent-terasmus-asia");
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

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">Azure DevOps Pipelines &amp; Deployments</h1>
        <p className="mt-1 text-sm text-slate-400">
          Generate centralized 13-stage YAML pipelines, trigger environment deployments, enforce
          production approvals, and stream stage execution logs.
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

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="block text-xs text-slate-400">Azure DevOps Connection</label>
            <select
              value={activeConn?.id ?? ""}
              onChange={(e) => setGitConnectionId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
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
            <label className="block text-xs text-slate-400">Level</label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as Exclude<HierarchyLevel, "shared">)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="level3">Level 3 (Workload)</option>
              <option value="platform_ai_gateway">Platform AI Gateway</option>
              <option value="level2">Level 2 (Regional)</option>
              <option value="level1">Level 1 (Governance)</option>
              <option value="level0">Level 0 (Bootstrap)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Workload Kind</label>
            <select
              disabled={level !== "level3"}
              value={workloadKind}
              onChange={(e) => setWorkloadKind(e.target.value as Level3WorkloadKind)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white disabled:opacity-40"
            >
              <option value="ai-agent">ai-agent</option>
              <option value="ai-ml">ai-ml</option>
              <option value="ai-rag">ai-rag</option>
              <option value="app">app</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Application</label>
            <input
              disabled={level !== "level3"}
              value={application}
              onChange={(e) => setApplication(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white disabled:opacity-40"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="block text-xs text-slate-400">Region</label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionalZone)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="asia">asia</option>
              <option value="americas">americas</option>
              <option value="australia">australia</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Target Environment</label>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              {(envQuery.data?.environments ?? []).map((e) => (
                <option key={e.code} value={e.code}>
                  {e.code} {e.requiresApproval ? "(Approval Required)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Repository Name</label>
            <input
              value={repositoryName}
              onChange={(e) => setRepositoryName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400">Branch</label>
            <input
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2 text-xs text-amber-300">
            {environment === "prd" && (
              <>
                <Lock className="h-3.5 w-3.5" />
                <span>Production approval gate is enforced and cannot be bypassed.</span>
              </>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                previewMutation.mutate({
                  level,
                  region,
                  workloadKind: level === "level3" ? workloadKind : undefined,
                  application: level === "level3" ? application : undefined,
                  environments: (envQuery.data?.environments ?? []).map((e) => e.code)
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs text-slate-200 hover:bg-slate-800"
            >
              <Eye className="h-3.5 w-3.5" /> Preview Pipeline YAML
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" /> Trigger Pipeline
            </button>
          </div>
        </div>

        {previewYaml && (
          <pre className="max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-emerald-300">
            <code>{previewYaml}</code>
          </pre>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <Rocket className="h-5 w-5 text-sky-400" />
          <h2 className="text-base font-semibold text-white">Deployment History</h2>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-4">Pipeline</th>
                <th className="py-2 pr-4">Env</th>
                <th className="py-2 pr-4">State Key</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(depQuery.data?.deployments ?? []).map((d) => (
                <tr key={d.id}>
                  <td className="py-2 pr-4 font-mono text-white">{d.pipelineName}</td>
                  <td className="py-2 pr-4 uppercase text-sky-300">{d.environmentCode}</td>
                  <td className="py-2 pr-4 font-mono text-purple-300">{d.stateKey}</td>
                  <td className="py-2 pr-4 uppercase text-amber-300">{d.status}</td>
                  <td className="py-2">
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
                        className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                      >
                        <Terminal className="h-3.5 w-3.5" /> Logs
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {logsView && (
          <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs">
            <div className="font-semibold text-white">Pipeline Stage Timeline &amp; Logs</div>
            {logsView.logs.map((l) => (
              <div key={l.stageName} className="rounded border border-slate-800 p-2.5">
                <div className="font-mono text-sky-300">{l.stageName}</div>
                <pre className="mt-1 whitespace-pre-wrap text-[11px] text-slate-300">{l.text}</pre>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

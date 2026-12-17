import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FolderPlus, Layers, Shield } from "lucide-react";
import { api } from "../api/client";

export function LandingZonesPage() {
  const qc = useQueryClient();
  const hierarchyQuery = useQuery({
    queryKey: ["landing-zone-hierarchy"],
    queryFn: api.getLandingZoneHierarchy
  });
  const gitQuery = useQuery({
    queryKey: ["git-connections"],
    queryFn: api.listGitConnections
  });

  const [selectedConnId, setSelectedConnId] = useState("");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const connections = gitQuery.data?.connections ?? [];
  const activeConnId = selectedConnId || connections[0]?.id || "";

  const provisionMutation = useMutation({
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

  const blueprints = hierarchyQuery.data?.blueprints ?? [];
  const workloads = hierarchyQuery.data?.workloads ?? [];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">
            Enterprise Landing Zone Hierarchy (L0–L3)
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Independent repository, pipeline, and remote Terraform state isolation across Level 0,
            Level 1 AI &amp; Enterprise Governance, Level 2 Regional Hubs, Regional AI Gateways, and
            Level 3 Workloads.
          </p>
        </div>
        <select
          value={activeConnId}
          onChange={(e) => setSelectedConnId(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        >
          <option value="">Select Git Connection to Provision...</option>
          {connections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.provider}: {c.organization}
            </option>
          ))}
        </select>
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

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <Layers className="h-5 w-5 text-sky-400" />
          <h2 className="text-base font-semibold text-white">Platform &amp; Foundation Repositories</h2>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {blueprints.map((bp) => (
            <div
              key={bp.key}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-sky-300">
                    {bp.hierarchyLevel}
                  </span>
                  {bp.initialized ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" /> Initialized
                    </span>
                  ) : (
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
                      Not Provisioned
                    </span>
                  )}
                </div>
                <div className="mt-2 font-mono text-sm font-semibold text-white">{bp.repoName}</div>
                <p className="mt-1 text-xs text-slate-400">{bp.purpose}</p>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-[11px]">
                <div className="space-y-0.5 font-mono text-slate-400">
                  <div>PL: {bp.pipelineName}</div>
                  {bp.stateKey && <div className="text-purple-300">State: {bp.stateKey}</div>}
                </div>
                {bp.key !== "ai-gateway-americas" &&
                  bp.key !== "ai-gateway-asia" &&
                  bp.key !== "ai-gateway-australia" && (
                    <button
                      type="button"
                      disabled={!activeConnId || provisionMutation.isPending}
                      onClick={() =>
                        provisionMutation.mutate({
                          gitConnectionId: activeConnId,
                          blueprintKey: bp.key,
                          createPullRequest: true
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-40"
                    >
                      <FolderPlus className="h-3.5 w-3.5" /> Initialize
                    </button>
                  )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-semibold text-white">Level 3 Workload Landing Zones</h2>
        </div>
        {workloads.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No Level 3 workloads registered yet. Generate infrastructure in Workloads &amp; Codegen
            or AI Landing Zone to create workload entries.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {workloads.map((wl) => (
              <div
                key={wl.id}
                className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">{wl.name}</span>
                    <span className="rounded bg-purple-500/15 px-2 py-0.5 text-[11px] text-purple-300">
                      {wl.workloadType}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                      {wl.region}
                    </span>
                  </div>
                  <span className="font-mono text-slate-400">{wl.architecturePattern}</span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {wl.environments.map((env) => (
                    <div
                      key={env.id}
                      className="rounded border border-slate-800 bg-slate-900/60 p-2.5 font-mono text-[11px]"
                    >
                      <div className="font-semibold uppercase text-emerald-300">
                        {env.environmentCode}
                      </div>
                      <div className="mt-1 text-slate-400">{env.variableGroupName}</div>
                      <div className="mt-0.5 truncate text-purple-300">{env.stateKey}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

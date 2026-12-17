import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FolderPlus, Layers, Shield } from "lucide-react";
import { api } from "../api/client";

export function LandingZonesPage() {
  const qc = useQueryClient();
  const baseId = useId();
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
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight text-[var(--text-primary)]">
            Enterprise Landing Zone Hierarchy (L0–L3)
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
            Independent repository, pipeline, and remote Terraform state isolation across Level 0,
            Level 1 AI &amp; Enterprise Governance, Level 2 Regional Hubs, Regional AI Gateways, and
            Level 3 Workloads.
          </p>
        </div>

        <div className="min-w-[16rem]">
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
            <option value="">Select Git Connection to Provision...</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.provider}: {c.organization}
              </option>
            ))}
          </select>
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

      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Platform &amp; Foundation Repositories
            </h2>
          </div>
          <span className="tabular-nums text-xs text-[var(--text-muted)]">
            {blueprints.length} blueprints
          </span>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {blueprints.map((bp) => {
            const isGatewayBlueprint =
              bp.key === "ai-gateway-americas" ||
              bp.key === "ai-gateway-asia" ||
              bp.key === "ai-gateway-australia";

            return (
              <article
                key={bp.key}
                className="surface-inset flex flex-col justify-between p-4 transition-colors hover:border-[var(--border-strong)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
                      style={{
                        backgroundColor: "var(--accent-primary-soft)",
                        color: "var(--accent-primary)"
                      }}
                    >
                      {bp.hierarchyLevel}
                    </span>
                    {bp.initialized ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--accent-success-soft)",
                          color: "var(--accent-success)"
                        }}
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Initialized
                      </span>
                    ) : (
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                        Not Provisioned
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2.5 font-mono text-sm font-semibold text-[var(--text-primary)]">
                    {bp.repoName}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {bp.purpose}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-[11px]">
                  <div className="min-w-0 space-y-0.5 font-mono text-[var(--text-muted)]">
                    <div className="truncate">PL: {bp.pipelineName}</div>
                    {bp.stateKey && (
                      <div className="truncate text-[var(--accent-purple)]">
                        State: {bp.stateKey}
                      </div>
                    )}
                  </div>
                  {isGatewayBlueprint ? (
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
                      Provision in AI Landing Zone
                    </span>
                  ) : (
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
                      className="btn-primary !min-h-[2rem] !px-3 !py-1 !text-xs"
                    >
                      <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" /> Initialize
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-[var(--accent-success)]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Level 3 Workload Landing Zones
            </h2>
          </div>
          <span className="tabular-nums text-xs text-[var(--text-muted)]">
            {workloads.length} active
          </span>
        </div>

        {workloads.length === 0 ? (
          <div className="surface-inset mt-4 p-5 text-center text-xs text-[var(--text-muted)]">
            No Level 3 workloads registered yet. Generate infrastructure in Workloads &amp; Codegen
            or AI Landing Zone to create workload entries.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {workloads.map((wl) => (
              <article key={wl.id} className="surface-inset p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {wl.name}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--accent-purple-soft)",
                        color: "var(--accent-purple)"
                      }}
                    >
                      {wl.workloadType}
                    </span>
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                      {wl.region}
                    </span>
                  </div>
                  <span className="font-mono text-[var(--text-muted)]">
                    {wl.architecturePattern}
                  </span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {wl.environments.map((env) => (
                    <div
                      key={env.id}
                      className="surface-card p-3 font-mono text-[11px]"
                    >
                      <div className="font-semibold uppercase text-[var(--accent-success)]">
                        {env.environmentCode}
                      </div>
                      <div className="mt-1 truncate text-[var(--text-secondary)]">
                        {env.variableGroupName}
                      </div>
                      <div className="mt-0.5 truncate text-[var(--accent-purple)]">
                        {env.stateKey}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

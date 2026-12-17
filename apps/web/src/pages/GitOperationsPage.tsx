import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  FolderTree,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2
} from "lucide-react";
import type { GitAuthMethod, GitProviderType } from "@tfai/shared";
import { api } from "../api/client";

export function GitOperationsPage() {
  const qc = useQueryClient();
  const connectionsQuery = useQuery({
    queryKey: ["git-connections"],
    queryFn: api.listGitConnections
  });
  const prsQuery = useQuery({
    queryKey: ["pull-requests"],
    queryFn: api.listPullRequests
  });

  const [provider, setProvider] = useState<GitProviderType>("azure_devops");
  const [authMethod, setAuthMethod] = useState<GitAuthMethod>("ado_oauth");
  const [organization, setOrganization] = useState("");
  const [project, setProject] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");

  const [selectedConnId, setSelectedConnId] = useState<string>("");
  const [selectedOrg, setSelectedOrg] = useState<string>("");
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [selectedRepo, setSelectedRepo] = useState<string>("");
  const [selectedBranch, setSelectedBranch] = useState<string>("main");
  const [newRepoName, setNewRepoName] = useState("");
  const [newBranchName, setNewBranchName] = useState("");
  const [statusMessage, setStatusMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  const connections = connectionsQuery.data?.connections ?? [];
  const activeConn = connections.find((c) => c.id === selectedConnId) ?? connections[0];
  const activeOrg = selectedOrg || activeConn?.organization || "";
  const activeProject = selectedProject || activeConn?.project || "";

  const orgsQuery = useQuery({
    queryKey: ["git-orgs", activeConn?.id],
    queryFn: () => api.listGitOrgs(activeConn!.id),
    enabled: Boolean(activeConn?.id)
  });

  const projectsQuery = useQuery({
    queryKey: ["git-projects", activeConn?.id, activeOrg],
    queryFn: () => api.listGitProjects(activeConn!.id, activeOrg),
    enabled: Boolean(activeConn?.id && activeConn.provider === "azure_devops" && activeOrg)
  });

  const reposQuery = useQuery({
    queryKey: ["git-repos", activeConn?.id, activeOrg, activeProject],
    queryFn: () => api.listGitRepos(activeConn!.id, activeOrg, activeProject || undefined),
    enabled: Boolean(
      activeConn?.id &&
        activeOrg &&
        (activeConn.provider === "github" || Boolean(activeProject))
    )
  });

  const branchesQuery = useQuery({
    queryKey: ["git-branches", activeConn?.id, selectedRepo, activeOrg, activeProject],
    queryFn: () =>
      api.listGitBranches(activeConn!.id, selectedRepo, activeOrg, activeProject || undefined),
    enabled: Boolean(activeConn?.id && selectedRepo && activeOrg)
  });

  const treeQuery = useQuery({
    queryKey: ["git-tree", activeConn?.id, selectedRepo, selectedBranch, activeOrg, activeProject],
    queryFn: () =>
      api.getGitTree(
        activeConn!.id,
        selectedRepo,
        selectedBranch,
        activeOrg,
        activeProject || undefined
      ),
    enabled: Boolean(activeConn?.id && selectedRepo && selectedBranch && activeOrg)
  });

  const commitsQuery = useQuery({
    queryKey: [
      "git-commits",
      activeConn?.id,
      selectedRepo,
      selectedBranch,
      activeOrg,
      activeProject
    ],
    queryFn: () =>
      api.getGitCommits(
        activeConn!.id,
        selectedRepo,
        selectedBranch,
        activeOrg,
        activeProject || undefined
      ),
    enabled: Boolean(activeConn?.id && selectedRepo && selectedBranch && activeOrg)
  });

  const connectMutation = useMutation({
    mutationFn: api.connectGit,
    onSuccess: (res) => {
      setToken("");
      setStatusMessage({ kind: "ok", text: res.validation.message });
      setSelectedConnId(res.connection.id);
      setSelectedOrg(res.connection.organization);
      setSelectedProject(res.connection.project ?? "");
      void qc.invalidateQueries({ queryKey: ["git-connections"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => {
      setToken("");
      setStatusMessage({ kind: "err", text: e.message });
    }
  });

  const oauthStartMutation = useMutation({
    mutationFn: ({ p, org }: { p: GitProviderType; org?: string }) => api.startGitOAuth(p, org),
    onSuccess: (res) => {
      window.location.href = res.authorizeUrl;
    },
    onError: (e: Error) => setStatusMessage({ kind: "err", text: e.message })
  });

  const createRepoMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      organization: string;
      project?: string;
      name: string;
    }) =>
      api.createGitRepo(payload.id, {
        organization: payload.organization,
        project: payload.project,
        name: payload.name,
        enforceEnterpriseNaming: true
      }),
    onSuccess: (res) => {
      setNewRepoName("");
      setSelectedRepo(res.repository.name);
      setStatusMessage({ kind: "ok", text: `Created enterprise repository ${res.repository.name}` });
      void qc.invalidateQueries({ queryKey: ["git-repos"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setStatusMessage({ kind: "err", text: e.message })
  });

  const createBranchMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      repo: string;
      organization: string;
      project?: string;
      fromBranch: string;
      newBranch: string;
    }) =>
      api.createGitBranch(payload.id, payload.repo, {
        organization: payload.organization,
        project: payload.project,
        fromBranch: payload.fromBranch,
        newBranch: payload.newBranch
      }),
    onSuccess: (res) => {
      setNewBranchName("");
      setSelectedBranch(res.branch.name);
      setStatusMessage({ kind: "ok", text: `Created branch ${res.branch.name}` });
      void qc.invalidateQueries({ queryKey: ["git-branches"] });
    },
    onError: (e: Error) => setStatusMessage({ kind: "err", text: e.message })
  });

  const deleteConnMutation = useMutation({
    mutationFn: api.deleteGitConnection,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["git-connections"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    }
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">Git Providers &amp; Pull Requests</h1>
        <p className="mt-1 text-sm text-slate-400">
          Authorize Azure DevOps Repos or GitHub via OAuth, GitHub App, or encrypted backend
          credentials. Tokens are encrypted with AES-256-GCM at rest and never exposed to the
          browser.
        </p>
      </div>

      {statusMessage && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            statusMessage.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {statusMessage.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Connect Git Organization</h2>
            <button
              type="button"
              onClick={() => oauthStartMutation.mutate({ p: provider, org: organization || undefined })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Start OAuth Flow
            </button>
          </div>

          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              connectMutation.mutate({
                provider,
                authMethod,
                organization,
                project: project || undefined,
                baseUrl: baseUrl || undefined,
                token
              });
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400">Git Provider</label>
                <select
                  value={provider}
                  onChange={(e) => {
                    const p = e.target.value as GitProviderType;
                    setProvider(p);
                    setAuthMethod(p === "github" ? "github_app" : "ado_oauth");
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="azure_devops">Azure DevOps Repos</option>
                  <option value="github">GitHub / GitHub Enterprise</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400">Auth Mechanism</label>
                <select
                  value={authMethod}
                  onChange={(e) => setAuthMethod(e.target.value as GitAuthMethod)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {provider === "github" ? (
                    <>
                      <option value="github_app">GitHub App Installation Token</option>
                      <option value="oauth">GitHub OAuth Token</option>
                      <option value="pat_encrypted">Fine-grained Token (Encrypted)</option>
                    </>
                  ) : (
                    <>
                      <option value="ado_oauth">Entra ID / OAuth Bearer</option>
                      <option value="pat_encrypted">Scoped ADO Token (Encrypted)</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400">Organization / Owner</label>
                <input
                  required
                  placeholder={provider === "github" ? "my-enterprise-org" : "my-ado-org"}
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">
                  {provider === "azure_devops" ? "Default ADO Project" : "Custom API Base URL (optional)"}
                </label>
                {provider === "azure_devops" ? (
                  <input
                    placeholder="Azure-Landing-Zones"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                ) : (
                  <input
                    placeholder="https://api.github.com"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400">
                Server-Validated Token (encrypted immediately, never stored in browser)
              </label>
              <input
                type="password"
                required
                autoComplete="off"
                placeholder="Paste OAuth / GitHub App / Scoped token..."
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>

            <button
              type="submit"
              disabled={connectMutation.isPending}
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {connectMutation.isPending ? "Validating with Provider..." : "Validate & Connect"}
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-base font-semibold text-white">Connected Git Organizations</h2>
          <div className="mt-3 space-y-2.5">
            {connections.length === 0 ? (
              <p className="text-xs text-slate-500">
                No Git connections yet. Sign in as <code>platform_engineer</code> or{" "}
                <code>admin</code> under Settings, then connect GitHub or Azure DevOps.
              </p>
            ) : (
              connections.map((c) => (
                <div
                  key={c.id}
                  onClick={() => {
                    setSelectedConnId(c.id);
                    setSelectedOrg(c.organization);
                    setSelectedProject(c.project ?? "");
                    setSelectedRepo("");
                  }}
                  className={`cursor-pointer rounded-lg border p-3 text-xs transition ${
                    activeConn?.id === c.id
                      ? "border-sky-500/60 bg-sky-500/10"
                      : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                      <span className="font-semibold text-white">{c.organization}</span>
                      {c.project && <span className="text-slate-400">/ {c.project}</span>}
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 uppercase text-[10px] text-slate-300">
                        {c.provider}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> {c.status}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteConnMutation.mutate(c.id);
                        }}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {activeConn && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-white">
              Repository &amp; Branch Explorer ({activeConn.organization})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activeOrg}
                onChange={(e) => setSelectedOrg(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              >
                {(orgsQuery.data?.organizations ?? [{ id: activeOrg, name: activeOrg, url: "" }]).map(
                  (o) => (
                    <option key={o.id} value={o.name}>
                      Org: {o.name}
                    </option>
                  )
                )}
              </select>

              {activeConn.provider === "azure_devops" && (
                <select
                  value={activeProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="">Select ADO Project...</option>
                  {(projectsQuery.data?.projects ?? []).map((p) => (
                    <option key={p.id} value={p.name}>
                      Project: {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-300">
                <span>Repositories</span>
                <button
                  type="button"
                  onClick={() => void reposQuery.refetch()}
                  className="text-slate-400 hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2.5 max-h-56 space-y-1.5 overflow-y-auto">
                {(reposQuery.data?.repositories ?? []).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedRepo(r.name);
                      setSelectedBranch(r.defaultBranch);
                    }}
                    className={`w-full rounded px-2.5 py-1.5 text-left text-xs ${
                      selectedRepo === r.name
                        ? "bg-sky-500/20 text-sky-300"
                        : "text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    <div className="font-mono">{r.name}</div>
                  </button>
                ))}
              </div>
              <form
                className="mt-3 flex gap-1.5 border-t border-slate-800 pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  createRepoMutation.mutate({
                    id: activeConn.id,
                    organization: activeOrg,
                    project: activeProject || undefined,
                    name: newRepoName
                  });
                }}
              >
                <input
                  placeholder="azure-level3-app-demo-asia"
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-500"
                >
                  <Plus className="h-3 w-3" /> Repo
                </button>
              </form>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-300">
                <span className="flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5 text-sky-400" /> Branches &amp; Files
                </span>
                <select
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                >
                  {(branchesQuery.data?.branches ?? [{ name: selectedBranch, sha: "", isDefault: true }]).map(
                    (b) => (
                      <option key={b.name} value={b.name}>
                        {b.name}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div className="mt-2.5 max-h-44 space-y-1 overflow-y-auto font-mono text-[11px] text-slate-400">
                {(treeQuery.data?.entries ?? []).slice(0, 40).map((entry) => (
                  <div key={entry.path} className="flex items-center gap-1.5 truncate">
                    <FolderTree className="h-3 w-3 shrink-0 text-slate-500" />
                    <span>{entry.path}</span>
                  </div>
                ))}
              </div>
              {selectedRepo && (
                <form
                  className="mt-3 flex gap-1.5 border-t border-slate-800 pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    createBranchMutation.mutate({
                      id: activeConn.id,
                      repo: selectedRepo,
                      organization: activeOrg,
                      project: activeProject || undefined,
                      fromBranch: selectedBranch,
                      newBranch: newBranchName
                    });
                  }}
                >
                  <input
                    placeholder="feature/app-asia-dev-aks"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-2.5 py-1 text-xs text-white hover:bg-sky-500"
                  >
                    <Plus className="h-3 w-3" /> Branch
                  </button>
                </form>
              )}
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <GitCommitHorizontal className="h-3.5 w-3.5 text-emerald-400" /> Commit History
              </div>
              <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto text-xs">
                {(commitsQuery.data?.commits ?? []).map((c) => (
                  <div key={c.sha} className="rounded border border-slate-800/80 bg-slate-900/60 p-2">
                    <div className="truncate font-medium text-slate-200">{c.message}</div>
                    <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                      <span>{c.authorName}</span>
                      <span>{c.sha.slice(0, 7)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2">
          <GitPullRequest className="h-5 w-5 text-sky-400" />
          <h2 className="text-base font-semibold text-white">Tracked Pull Requests</h2>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-4">PR #</th>
                <th className="py-2 pr-4">Title</th>
                <th className="py-2 pr-4">Branches</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(prsQuery.data?.pullRequests ?? []).map((pr) => (
                <tr key={pr.id}>
                  <td className="py-2 pr-4 font-mono text-slate-300">#{pr.prNumber}</td>
                  <td className="py-2 pr-4 text-white">{pr.title}</td>
                  <td className="py-2 pr-4 font-mono text-slate-400">
                    {pr.sourceBranch} → {pr.targetBranch}
                  </td>
                  <td className="py-2 pr-4 uppercase text-sky-300">{pr.status}</td>
                  <td className="py-2">
                    <a
                      href={pr.prUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:underline"
                    >
                      Open
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

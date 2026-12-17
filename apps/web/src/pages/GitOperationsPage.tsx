import { useId, useState } from "react";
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
  const baseId = useId();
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
        (activeConn.provider === "github" ||
          activeConn.provider === "gitea" ||
          Boolean(activeProject))
    )
  });

  const [prTitle, setPrTitle] = useState("");
  const [prTargetBranch, setPrTargetBranch] = useState("main");
  const [prDescription, setPrDescription] = useState("");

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
      setSelectedConnId("");
      setSelectedRepo("");
      void qc.invalidateQueries({ queryKey: ["git-connections"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setStatusMessage({ kind: "err", text: e.message })
  });

  const createPrMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      repo: string;
      body: Parameters<typeof api.createPullRequest>[2];
    }) => api.createPullRequest(payload.id, payload.repo, payload.body),
    onSuccess: (res) => {
      setPrTitle("");
      setPrDescription("");
      setStatusMessage({
        kind: "ok",
        text: `Created Pull Request #${res.pullRequest.prNumber}: ${res.pullRequest.title}`
      });
      void qc.invalidateQueries({ queryKey: ["pull-requests"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setStatusMessage({ kind: "err", text: e.message })
  });

  const syncPrMutation = useMutation({
    mutationFn: ({ id, connId, org, proj }: { id: string; connId?: string; org?: string; proj?: string }) =>
      api.syncPullRequest(id, {
        connectionId: connId,
        organization: org,
        project: proj
      }),
    onSuccess: (res) => {
      setStatusMessage({
        kind: "ok",
        text: `Synced PR #${res.pullRequest.prNumber} — status is '${res.pullRequest.status}'.`
      });
      void qc.invalidateQueries({ queryKey: ["pull-requests"] });
    },
    onError: (e: Error) => setStatusMessage({ kind: "err", text: e.message })
  });

  const pullRequests = prsQuery.data?.pullRequests ?? [];

  return (
    <div className="space-y-8">
      <header className="border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-editorial text-3xl font-medium tracking-tight text-[var(--text-primary)]">
          Git Providers &amp; Pull Requests
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
          Authorize Azure DevOps Repos or GitHub via OAuth, GitHub App, or encrypted backend
          credentials. Tokens are encrypted with AES-256-GCM at rest and never exposed to the
          browser.
        </p>
      </header>

      {statusMessage && (
        <div
          role={statusMessage.kind === "err" ? "alert" : "status"}
          className="surface-card flex items-center gap-2.5 px-4 py-3 text-sm"
          style={{
            borderColor:
              statusMessage.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)",
            backgroundColor:
              statusMessage.kind === "ok"
                ? "var(--accent-success-soft)"
                : "var(--accent-danger-soft)",
            color: statusMessage.kind === "ok" ? "var(--accent-success)" : "var(--accent-danger)"
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="surface-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Connect Git Organization
            </h2>
            <button
              type="button"
              disabled={oauthStartMutation.isPending}
              onClick={() =>
                oauthStartMutation.mutate({ p: provider, org: organization || undefined })
              }
              className="btn-secondary !min-h-[2rem] !px-3 !py-1 !text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              Start OAuth Flow
            </button>
          </div>

          <form
            className="mt-4 space-y-4"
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
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${baseId}-provider`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Git Provider
                </label>
                <select
                  id={`${baseId}-provider`}
                  value={provider}
                  onChange={(e) => {
                    const p = e.target.value as GitProviderType;
                    setProvider(p);
                    setAuthMethod(
                      p === "github" ? "github_app" : p === "gitea" ? "pat_encrypted" : "ado_oauth"
                    );
                    if (p === "gitea" && !baseUrl) setBaseUrl("http://localhost:3000");
                  }}
                  className="input-material mt-1.5 w-full"
                >
                  <option value="azure_devops">Azure DevOps Repos</option>
                  <option value="github">GitHub / GitHub Enterprise</option>
                  <option value="gitea">Gitea (Local Docker / Self-Hosted)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-auth`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Auth Mechanism
                </label>
                <select
                  id={`${baseId}-auth`}
                  value={authMethod}
                  onChange={(e) => setAuthMethod(e.target.value as GitAuthMethod)}
                  className="input-material mt-1.5 w-full"
                >
                  {provider === "github" ? (
                    <>
                      <option value="github_app">GitHub App Installation Token</option>
                      <option value="oauth">GitHub OAuth Token</option>
                      <option value="pat_encrypted">Fine-grained Token (Encrypted)</option>
                    </>
                  ) : provider === "gitea" ? (
                    <option value="pat_encrypted">Gitea Personal Token (Encrypted)</option>
                  ) : (
                    <>
                      <option value="ado_oauth">Entra ID / OAuth Bearer</option>
                      <option value="pat_encrypted">Scoped ADO Token (Encrypted)</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor={`${baseId}-org`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Organization / Owner
                </label>
                <input
                  id={`${baseId}-org`}
                  required
                  placeholder={provider === "github" ? "my-enterprise-org" : "my-ado-org"}
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  className="input-material mt-1.5 w-full"
                />
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-project-or-url`}
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  {provider === "azure_devops"
                    ? "Default ADO Project"
                    : "Custom API Base URL (optional)"}
                </label>
                {provider === "azure_devops" ? (
                  <input
                    id={`${baseId}-project-or-url`}
                    placeholder="Azure-Landing-Zones"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    className="input-material mt-1.5 w-full"
                  />
                ) : (
                  <input
                    id={`${baseId}-project-or-url`}
                    placeholder={
                      provider === "gitea" ? "http://localhost:3000" : "https://api.github.com"
                    }
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="input-material mt-1.5 w-full"
                  />
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor={`${baseId}-token`}
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Server-Validated Token (encrypted immediately, never stored in browser)
              </label>
              <input
                id={`${baseId}-token`}
                type="password"
                required
                autoComplete="off"
                placeholder="Paste OAuth / GitHub App / Scoped token..."
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="input-material mt-1.5 w-full"
              />
            </div>

            <button
              type="submit"
              disabled={connectMutation.isPending}
              className="btn-primary"
            >
              {connectMutation.isPending ? "Validating with Provider..." : "Validate & Connect"}
            </button>
          </form>
        </section>

        <section className="surface-card p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Connected Git Organizations
            </h2>
            <span className="tabular-nums text-xs text-[var(--text-muted)]">
              {connections.length} connected
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            {connections.length === 0 ? (
              <div className="surface-inset p-5 text-xs text-[var(--text-muted)]">
                No Git connections yet. Sign in as{" "}
                <code className="font-mono text-[var(--text-primary)]">platform_engineer</code> or{" "}
                <code className="font-mono text-[var(--text-primary)]">admin</code> under Settings,
                then connect GitHub or Azure DevOps.
              </div>
            ) : (
              connections.map((c) => {
                const isSelected = activeConn?.id === c.id;
                return (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs transition-colors ${
                      isSelected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedConnId(c.id);
                        setSelectedOrg(c.organization);
                        setSelectedProject(c.project ?? "");
                        setSelectedRepo("");
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <ShieldCheck
                        className="h-4 w-4 shrink-0 text-[var(--accent-success)]"
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold text-[var(--text-primary)]">
                        {c.organization}
                      </span>
                      {c.project && (
                        <span className="truncate text-[var(--text-secondary)]">
                          / {c.project}
                        </span>
                      )}
                      <span className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--text-secondary)]">
                        {c.provider}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: "var(--accent-success-soft)",
                          color: "var(--accent-success)"
                        }}
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> {c.status}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${c.organization} connection`}
                        onClick={() => deleteConnMutation.mutate(c.id)}
                        className="rounded p-1 text-[var(--text-muted)] transition-colors hover:text-[var(--accent-danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {activeConn && (
        <section className="surface-card space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Repository &amp; Branch Explorer ({activeConn.organization})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${baseId}-explorer-org`} className="sr-only">
                Active Organization
              </label>
              <select
                id={`${baseId}-explorer-org`}
                value={activeOrg}
                onChange={(e) => setSelectedOrg(e.target.value)}
                className="input-material !min-h-[2rem] !py-1 !text-xs"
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
                <>
                  <label htmlFor={`${baseId}-explorer-proj`} className="sr-only">
                    Active ADO Project
                  </label>
                  <select
                    id={`${baseId}-explorer-proj`}
                    value={activeProject}
                    onChange={(e) => setSelectedProject(e.target.value)}
                    className="input-material !min-h-[2rem] !py-1 !text-xs"
                  >
                    <option value="">Select ADO Project...</option>
                    {(projectsQuery.data?.projects ?? []).map((p) => (
                      <option key={p.id} value={p.name}>
                        Project: {p.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="surface-inset flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                  <span>Repositories</span>
                  <button
                    type="button"
                    aria-label="Refresh repositories"
                    onClick={() => void reposQuery.refetch()}
                    className="rounded p-1 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-2.5 max-h-56 space-y-1 overflow-y-auto">
                  {(reposQuery.data?.repositories ?? []).length === 0 ? (
                    <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                      No repositories found for selection.
                    </p>
                  ) : (
                    (reposQuery.data?.repositories ?? []).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSelectedRepo(r.name);
                          setSelectedBranch(r.defaultBranch);
                        }}
                        className={`w-full rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                          selectedRepo === r.name
                            ? "bg-[var(--accent-primary-soft)] font-semibold text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <div className="truncate font-mono">{r.name}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
              <form
                className="mt-3 flex gap-1.5 border-t border-[var(--border-subtle)] pt-3"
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
                <label htmlFor={`${baseId}-new-repo`} className="sr-only">
                  New repository name
                </label>
                <input
                  id={`${baseId}-new-repo`}
                  placeholder="azure-level3-app-demo-asia"
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  className="input-material min-w-0 flex-1 !min-h-[2rem] !px-2.5 !py-1 !text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={createRepoMutation.isPending}
                  className="btn-primary !min-h-[2rem] !px-2.5 !py-1 !text-xs"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" /> Repo
                </button>
              </form>
            </div>

            <div className="surface-inset flex flex-col justify-between p-4">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <span className="flex items-center gap-1.5">
                    <GitBranch className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    Branches &amp; Files
                  </span>
                  <label htmlFor={`${baseId}-branch-select`} className="sr-only">
                    Active branch
                  </label>
                  <select
                    id={`${baseId}-branch-select`}
                    value={selectedBranch}
                    onChange={(e) => setSelectedBranch(e.target.value)}
                    className="input-material !min-h-[1.75rem] !px-2 !py-0.5 !text-xs font-mono"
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
                <div className="mt-2.5 max-h-48 space-y-1 overflow-y-auto font-mono text-[11px] text-[var(--text-secondary)]">
                  {(treeQuery.data?.entries ?? []).length === 0 ? (
                    <p className="py-4 text-center font-sans text-xs text-[var(--text-muted)]">
                      {selectedRepo
                        ? "No files in branch root."
                        : "Select a repository to inspect its file tree."}
                    </p>
                  ) : (
                    (treeQuery.data?.entries ?? []).slice(0, 40).map((entry) => (
                      <div key={entry.path} className="flex items-center gap-1.5 truncate">
                        <FolderTree
                          className="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                          aria-hidden="true"
                        />
                        <span className="truncate">{entry.path}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              {selectedRepo && (
                <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
                  <form
                    className="flex gap-1.5"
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
                    <label htmlFor={`${baseId}-new-branch`} className="sr-only">
                      New branch name
                    </label>
                    <input
                      id={`${baseId}-new-branch`}
                      placeholder="feature/app-eu-dev-aks"
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      className="input-material min-w-0 flex-1 !min-h-[2rem] !px-2.5 !py-1 !text-xs font-mono"
                    />
                    <button
                      type="submit"
                      disabled={createBranchMutation.isPending}
                      className="btn-primary !min-h-[2rem] !px-2.5 !py-1 !text-xs"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" /> Branch
                    </button>
                  </form>

                  <form
                    className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      createPrMutation.mutate({
                        id: activeConn.id,
                        repo: selectedRepo,
                        body: {
                          organization: activeOrg,
                          project: activeProject || undefined,
                          title: prTitle || `[INFRA] Update ${selectedRepo} (${selectedBranch})`,
                          description: prDescription || "Submitted from TFAI Git & Pull Requests",
                          sourceBranch: selectedBranch,
                          targetBranch: prTargetBranch
                        }
                      });
                    }}
                  >
                    <div className="text-[11px] font-semibold text-[var(--text-primary)]">
                      Create Pull Request ({selectedBranch} → {prTargetBranch})
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        aria-label="Pull Request Title"
                        placeholder="PR title..."
                        value={prTitle}
                        onChange={(e) => setPrTitle(e.target.value)}
                        className="input-material min-w-0 flex-1 !min-h-[1.85rem] !px-2 !py-1 !text-xs"
                      />
                      <input
                        aria-label="Target Base Branch"
                        placeholder="main"
                        value={prTargetBranch}
                        onChange={(e) => setPrTargetBranch(e.target.value)}
                        className="input-material w-20 !min-h-[1.85rem] !px-2 !py-1 !text-xs font-mono"
                      />
                      <button
                        type="submit"
                        disabled={createPrMutation.isPending || selectedBranch === prTargetBranch}
                        className="btn-secondary !min-h-[1.85rem] !px-2.5 !py-1 !text-xs"
                      >
                        <GitPullRequest className="h-3 w-3" aria-hidden="true" /> PR
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>

            <div className="surface-inset p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <GitCommitHorizontal
                  className="h-3.5 w-3.5 text-[var(--accent-success)]"
                  aria-hidden="true"
                />
                Commit History
              </div>
              <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto text-xs">
                {(commitsQuery.data?.commits ?? []).length === 0 ? (
                  <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                    {selectedRepo
                      ? "No recent commits on selected branch."
                      : "Select a repository to view commits."}
                  </p>
                ) : (
                  (commitsQuery.data?.commits ?? []).map((c) => (
                    <div key={c.sha} className="surface-card p-2.5">
                      <div className="truncate font-medium text-[var(--text-primary)]">
                        {c.message}
                      </div>
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
                        <span className="truncate">{c.authorName}</span>
                        <span className="shrink-0">{c.sha.slice(0, 7)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="surface-card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitPullRequest className="h-5 w-5 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Tracked Pull Requests
            </h2>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="tabular-nums text-xs text-[var(--text-muted)]">
              {pullRequests.length} total
            </span>
            <button
              type="button"
              onClick={() => void prsQuery.refetch()}
              className="btn-secondary !min-h-[1.75rem] !px-2.5 !py-1 !text-xs"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">
              Tracked pull requests across connected Azure DevOps and GitHub repositories
            </caption>
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <tr>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  PR #
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Title
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Branches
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
              {pullRequests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                    No pull requests tracked yet. Create one from Terraform Studio or above.
                  </td>
                </tr>
              ) : (
                pullRequests.map((pr) => (
                  <tr key={pr.id}>
                    <td className="tabular-nums py-2.5 pr-4 font-mono text-[var(--text-secondary)]">
                      #{pr.prNumber}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                      {pr.title}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[var(--text-secondary)]">
                      {pr.sourceBranch} → {pr.targetBranch}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className="inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor:
                            pr.status === "merged"
                              ? "var(--accent-success-soft)"
                              : "var(--accent-primary-soft)",
                          color:
                            pr.status === "merged"
                              ? "var(--accent-success)"
                              : "var(--accent-primary)"
                        }}
                      >
                        {pr.status}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={syncPrMutation.isPending}
                          onClick={() =>
                            syncPrMutation.mutate({
                              id: pr.id,
                              connId: activeConn?.id,
                              org: activeOrg || undefined,
                              proj: activeProject || undefined
                            })
                          }
                          className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" /> Sync
                        </button>
                        <a
                          href={pr.prUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          Open <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

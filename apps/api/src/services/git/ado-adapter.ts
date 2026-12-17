import type {
  GitAuthMethod,
  GitBranchInfo,
  GitCommitSummary,
  GitConnectionValidationResult,
  GitFileChange,
  GitOrgInfo,
  GitProjectInfo,
  GitPullRequestInfo,
  GitRepoInfo,
  GitTreeEntry
} from "@tfai/shared";
import {
  GitProviderError,
  type CreatePullRequestInput,
  type CreateRepoInput,
  type GitProviderAdapter,
  type GitRepoRef
} from "./types.js";

export class AzureDevOpsAdapter implements GitProviderAdapter {
  private readonly baseUrl: string;
  private readonly organization: string;
  private readonly authMethod: GitAuthMethod;
  private readonly authHeader: string;

  constructor(options: {
    token: string;
    organization: string;
    baseUrl?: string;
    authMethod: GitAuthMethod;
  }) {
    this.baseUrl = (options.baseUrl || "https://dev.azure.com").replace(/\/+$/, "");
    this.organization = options.organization;
    this.authMethod = options.authMethod;
    this.authHeader =
      options.authMethod === "ado_oauth" || options.authMethod === "oauth"
        ? `Bearer ${options.token}`
        : `Basic ${Buffer.from(`:${options.token}`, "utf8").toString("base64")}`;
  }

  private async request<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: this.authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(init?.headers ?? {})
      }
    });
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new GitProviderError(
        "azure_devops",
        `Azure DevOps API ${res.status}: ${text.slice(0, 300)}`,
        res.status
      );
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private repoBase(repoRef: GitRepoRef): string {
    const org = encodeURIComponent(repoRef.organization || this.organization);
    const project = encodeURIComponent(repoRef.project || "");
    if (!project) {
      throw new GitProviderError("azure_devops", "Azure DevOps project is required", 400);
    }
    const repo = encodeURIComponent(repoRef.remoteRepoId || repoRef.repository);
    return `${this.baseUrl}/${org}/${project}/_apis/git/repositories/${repo}`;
  }

  async validateConnection(): Promise<GitConnectionValidationResult> {
    const org = encodeURIComponent(this.organization);
    const data = await this.request<{
      authenticatedUser?: { id?: string; providerDisplayName?: string };
    }>(`${this.baseUrl}/${org}/_apis/connectionData?api-version=7.1`);

    const identity = data.authenticatedUser?.providerDisplayName ?? "Azure DevOps Principal";
    return {
      valid: true,
      provider: "azure_devops",
      authMethod: this.authMethod,
      authenticatedIdentity: identity,
      scopes: ["vso.code_full", "vso.build_execute", "vso.project"],
      message: `Connected to Azure DevOps org '${this.organization}' as ${identity}`
    };
  }

  async listOrganizations(): Promise<GitOrgInfo[]> {
    return [
      {
        id: this.organization,
        name: this.organization,
        url: `${this.baseUrl}/${encodeURIComponent(this.organization)}`
      }
    ];
  }

  async listProjects(organization: string): Promise<GitProjectInfo[]> {
    const org = encodeURIComponent(organization || this.organization);
    const res = await this.request<{
      value: Array<{ id: string; name: string; state: string }>;
    }>(`${this.baseUrl}/${org}/_apis/projects?api-version=7.1`);
    return res.value.map((p) => ({ id: p.id, name: p.name, state: p.state }));
  }

  async listRepositories(organization: string, project?: string | null): Promise<GitRepoInfo[]> {
    if (!project) {
      throw new GitProviderError("azure_devops", "Project is required to list repositories", 400);
    }
    const org = encodeURIComponent(organization || this.organization);
    const proj = encodeURIComponent(project);
    const res = await this.request<{
      value: Array<{
        id: string;
        name: string;
        defaultBranch?: string;
        webUrl?: string;
        remoteUrl?: string;
      }>;
    }>(`${this.baseUrl}/${org}/${proj}/_apis/git/repositories?api-version=7.1`);

    return res.value.map((r) => ({
      id: r.id,
      name: r.name,
      fullName: `${organization}/${project}/${r.name}`,
      defaultBranch: (r.defaultBranch ?? "refs/heads/main").replace(/^refs\/heads\//, ""),
      url: r.webUrl ?? r.remoteUrl ?? "",
      isPrivate: true
    }));
  }

  async createRepository(input: CreateRepoInput): Promise<GitRepoInfo> {
    if (!input.project) {
      throw new GitProviderError("azure_devops", "Project is required to create repository", 400);
    }
    const org = encodeURIComponent(input.organization || this.organization);
    const proj = encodeURIComponent(input.project);
    const created = await this.request<{
      id: string;
      name: string;
      defaultBranch?: string;
      webUrl?: string;
    }>(`${this.baseUrl}/${org}/${proj}/_apis/git/repositories?api-version=7.1`, {
      method: "POST",
      body: JSON.stringify({ name: input.name })
    });

    // Initialize empty repo with README.md on main so branches and PRs work cleanly
    await this.request(`${this.baseUrl}/${org}/${proj}/_apis/git/repositories/${created.id}/pushes?api-version=7.1`, {
      method: "POST",
      body: JSON.stringify({
        refUpdates: [
          {
            name: "refs/heads/main",
            oldObjectId: "0000000000000000000000000000000000000000"
          }
        ],
        commits: [
          {
            comment: "chore: initialize enterprise repository",
            changes: [
              {
                changeType: "add",
                item: { path: "/README.md" },
                newContent: {
                  content: `# ${input.name}\n\n${input.description ?? "Managed by Enterprise Azure Terraform Automation Platform"}\n`,
                  contentType: "rawtext"
                }
              }
            ]
          }
        ]
      })
    });

    return {
      id: created.id,
      name: created.name,
      fullName: `${input.organization}/${input.project}/${created.name}`,
      defaultBranch: "main",
      url: created.webUrl ?? "",
      isPrivate: true
    };
  }

  async listBranches(repoRef: GitRepoRef): Promise<GitBranchInfo[]> {
    const base = this.repoBase(repoRef);
    const [repoMeta, refsRes] = await Promise.all([
      this.request<{ defaultBranch?: string }>(`${base}?api-version=7.1`),
      this.request<{ value: Array<{ name: string; objectId: string }> }>(
        `${base}/refs?filter=heads/&api-version=7.1`
      )
    ]);
    const def = (repoMeta.defaultBranch ?? "refs/heads/main").replace(/^refs\/heads\//, "");
    return refsRes.value.map((r) => {
      const name = r.name.replace(/^refs\/heads\//, "");
      return { name, sha: r.objectId, isDefault: name === def };
    });
  }

  async getTree(repoRef: GitRepoRef, branch: string): Promise<GitTreeEntry[]> {
    const base = this.repoBase(repoRef);
    try {
      const res = await this.request<{
        value: Array<{ path: string; isFolder?: boolean; objectId?: string }>;
      }>(
        `${base}/items?recursionLevel=Full&versionDescriptor.version=${encodeURIComponent(
          branch
        )}&versionDescriptor.versionType=branch&api-version=7.1`
      );
      return res.value
        .filter((i) => i.path !== "/")
        .map((i) => ({
          path: i.path.replace(/^\/+/, ""),
          type: i.isFolder ? "tree" : "blob",
          sha: i.objectId
        }));
    } catch (err) {
      if (err instanceof GitProviderError && err.statusCode === 404) return [];
      throw err;
    }
  }

  async getFiles(
    repoRef: GitRepoRef,
    branch: string,
    paths: string[]
  ): Promise<Record<string, string | null>> {
    const base = this.repoBase(repoRef);
    const out: Record<string, string | null> = {};
    for (const rawPath of paths) {
      const cleanPath = rawPath.replace(/^\/+/, "");
      const url = `${base}/items?path=${encodeURIComponent(
        `/${cleanPath}`
      )}&includeContent=true&versionDescriptor.version=${encodeURIComponent(
        branch
      )}&versionDescriptor.versionType=branch&api-version=7.1`;
      const res = await fetch(url, {
        headers: { Authorization: this.authHeader, Accept: "application/json" }
      });
      if (res.status === 404) {
        out[cleanPath] = null;
        continue;
      }
      if (!res.ok) {
        throw new GitProviderError("azure_devops", `Failed to read '${cleanPath}': ${res.status}`, res.status);
      }
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        const json = (await res.json()) as { content?: string };
        out[cleanPath] = json.content ?? null;
      } else {
        out[cleanPath] = await res.text();
      }
    }
    return out;
  }

  async createBranch(
    repoRef: GitRepoRef,
    fromBranch: string,
    newBranch: string
  ): Promise<GitBranchInfo> {
    const base = this.repoBase(repoRef);
    const branches = await this.listBranches(repoRef);
    const source = branches.find((b) => b.name === fromBranch);
    if (!source) {
      throw new GitProviderError("azure_devops", `Base branch '${fromBranch}' not found`, 404);
    }

    await this.request(`${base}/refs?api-version=7.1`, {
      method: "POST",
      body: JSON.stringify([
        {
          name: `refs/heads/${newBranch}`,
          oldObjectId: "0000000000000000000000000000000000000000",
          newObjectId: source.sha
        }
      ])
    });
    return { name: newBranch, sha: source.sha, isDefault: false };
  }

  async commitFiles(
    repoRef: GitRepoRef,
    branch: string,
    message: string,
    changes: GitFileChange[]
  ): Promise<{ commitSha: string; url?: string }> {
    const base = this.repoBase(repoRef);
    const [branches, existingTree] = await Promise.all([
      this.listBranches(repoRef),
      this.getTree(repoRef, branch)
    ]);
    const targetBranch = branches.find((b) => b.name === branch);
    if (!targetBranch) {
      throw new GitProviderError("azure_devops", `Branch '${branch}' not found`, 404);
    }
    const existingPaths = new Set(existingTree.filter((t) => t.type === "blob").map((t) => t.path));

    const adoChanges = changes.map((c) => {
      const cleanPath = c.path.replace(/^\/+/, "");
      const exists = existingPaths.has(cleanPath);
      if (c.delete) {
        return {
          changeType: "delete",
          item: { path: `/${cleanPath}` }
        };
      }
      return {
        changeType: exists ? "edit" : "add",
        item: { path: `/${cleanPath}` },
        newContent: {
          content: c.content,
          contentType: "rawtext"
        }
      };
    });

    const push = await this.request<{
      commits?: Array<{ commitId: string; url?: string }>;
    }>(`${base}/pushes?api-version=7.1`, {
      method: "POST",
      body: JSON.stringify({
        refUpdates: [{ name: `refs/heads/${branch}`, oldObjectId: targetBranch.sha }],
        commits: [{ comment: message, changes: adoChanges }]
      })
    });

    const commit = push.commits?.[0];
    return {
      commitSha: commit?.commitId ?? targetBranch.sha,
      url: commit?.url
    };
  }

  async createPullRequest(
    repoRef: GitRepoRef,
    input: CreatePullRequestInput
  ): Promise<GitPullRequestInfo> {
    const base = this.repoBase(repoRef);
    const pr = await this.request<{
      pullRequestId: number;
      title: string;
      sourceRefName: string;
      targetRefName: string;
      status: string;
      mergeStatus?: string;
      url?: string;
    }>(`${base}/pullrequests?api-version=7.1`, {
      method: "POST",
      body: JSON.stringify({
        sourceRefName: `refs/heads/${input.sourceBranch}`,
        targetRefName: `refs/heads/${input.targetBranch}`,
        title: input.title,
        description: input.description
      })
    });

    return mapAdoPr(pr, this.baseUrl, repoRef);
  }

  async getPullRequestStatus(
    repoRef: GitRepoRef,
    prNumberOrId: string
  ): Promise<GitPullRequestInfo> {
    const base = this.repoBase(repoRef);
    const pr = await this.request<{
      pullRequestId: number;
      title: string;
      sourceRefName: string;
      targetRefName: string;
      status: string;
      mergeStatus?: string;
      url?: string;
    }>(`${base}/pullrequests/${encodeURIComponent(prNumberOrId)}?api-version=7.1`);

    return mapAdoPr(pr, this.baseUrl, repoRef);
  }

  async getCommitHistory(
    repoRef: GitRepoRef,
    branch: string,
    limit = 20
  ): Promise<GitCommitSummary[]> {
    const base = this.repoBase(repoRef);
    const res = await this.request<{
      value: Array<{
        commitId: string;
        comment: string;
        author: { name: string; email: string; date: string };
        remoteUrl?: string;
      }>;
    }>(
      `${base}/commits?searchCriteria.itemVersion.version=${encodeURIComponent(
        branch
      )}&searchCriteria.$top=${limit}&api-version=7.1`
    );

    return res.value.map((c) => ({
      sha: c.commitId,
      message: c.comment,
      authorName: c.author.name,
      authorEmail: c.author.email,
      authoredAt: c.author.date,
      url: c.remoteUrl
    }));
  }
}

function mapAdoPr(
  pr: {
    pullRequestId: number;
    title: string;
    sourceRefName: string;
    targetRefName: string;
    status: string;
    mergeStatus?: string;
    url?: string;
  },
  baseUrl: string,
  repoRef: GitRepoRef
): GitPullRequestInfo {
  const mappedStatus: GitPullRequestInfo["status"] =
    pr.status === "completed"
      ? "merged"
      : pr.status === "abandoned"
        ? "abandoned"
        : pr.status === "active"
          ? "open"
          : "closed";
  return {
    providerPrId: String(pr.pullRequestId),
    prNumber: pr.pullRequestId,
    title: pr.title,
    sourceBranch: pr.sourceRefName.replace(/^refs\/heads\//, ""),
    targetBranch: pr.targetRefName.replace(/^refs\/heads\//, ""),
    url:
      pr.url ??
      `${baseUrl}/${repoRef.organization}/${repoRef.project}/_git/${repoRef.repository}/pullrequest/${pr.pullRequestId}`,
    status: mappedStatus,
    mergeStatus: pr.mergeStatus
  };
}

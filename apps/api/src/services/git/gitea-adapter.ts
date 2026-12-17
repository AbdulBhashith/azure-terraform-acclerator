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

function normalizeGiteaApiBase(rawBaseUrl?: string): string {
  const cleaned = (rawBaseUrl || "http://localhost:3000").trim().replace(/\/+$/, "");
  return cleaned.endsWith("/api/v1") ? cleaned : `${cleaned}/api/v1`;
}

export class GiteaAdapter implements GitProviderAdapter {
  private readonly apiBase: string;
  private readonly authHeader: string;
  private readonly authMethod: GitAuthMethod;
  private cachedLogin: string | null = null;

  constructor(options: { token: string; baseUrl?: string; authMethod: GitAuthMethod }) {
    this.apiBase = normalizeGiteaApiBase(options.baseUrl);
    this.authMethod = options.authMethod;
    this.authHeader = `token ${options.token}`;
  }

  private async request<T>(apiPath: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.apiBase}${apiPath}`, {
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
        "gitea",
        `Gitea API ${res.status}: ${text.slice(0, 300)}`,
        res.status
      );
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private async getUserInfo(): Promise<{ id: number; login: string; html_url?: string }> {
    const data = await this.request<{
      id: number;
      login?: string;
      username?: string;
      html_url?: string;
    }>("/user");
    const login = data.login || data.username || "gitea-user";
    this.cachedLogin = login;
    return { id: data.id, login, html_url: data.html_url };
  }

  async validateConnection(): Promise<GitConnectionValidationResult> {
    const user = await this.getUserInfo();
    return {
      valid: true,
      provider: "gitea",
      authMethod: this.authMethod,
      authenticatedIdentity: user.login,
      scopes: ["write:repository", "write:organization", "write:user"],
      message: `Authenticated to Gitea as ${user.login}`
    };
  }

  async listOrganizations(): Promise<GitOrgInfo[]> {
    const [orgsRes, user] = await Promise.all([
      this.request<Array<{ id: number; username?: string; name?: string }>>("/user/orgs?limit=100"),
      this.getUserInfo()
    ]);

    const orgs: GitOrgInfo[] = orgsRes.map((o) => {
      const name = o.username || o.name || String(o.id);
      return {
        id: String(o.id),
        name,
        url: `${this.apiBase.replace(/\/api\/v1$/, "")}/${encodeURIComponent(name)}`
      };
    });

    if (!orgs.some((o) => o.name === user.login)) {
      orgs.unshift({
        id: String(user.id),
        name: user.login,
        url: user.html_url || `${this.apiBase.replace(/\/api\/v1$/, "")}/${encodeURIComponent(user.login)}`
      });
    }
    return orgs;
  }

  async listProjects(): Promise<GitProjectInfo[]> {
    return [];
  }

  async listRepositories(organization: string): Promise<GitRepoInfo[]> {
    const login = this.cachedLogin ?? (await this.getUserInfo()).login;
    const repos =
      organization === login
        ? (await this.request<Array<{
            id: number;
            name: string;
            full_name: string;
            default_branch?: string;
            html_url: string;
            private?: boolean;
            owner?: { login?: string; username?: string };
          }>>("/user/repos?limit=100")).filter(
            (r) => !r.owner || (r.owner.login || r.owner.username) === login
          )
        : await this.request<
            Array<{
              id: number;
              name: string;
              full_name: string;
              default_branch?: string;
              html_url: string;
              private?: boolean;
            }>
          >(`/orgs/${encodeURIComponent(organization)}/repos?limit=100`);

    return repos.map((r) => ({
      id: String(r.id),
      name: r.name,
      fullName: r.full_name,
      defaultBranch: r.default_branch || "main",
      url: r.html_url,
      isPrivate: Boolean(r.private)
    }));
  }

  async createRepository(input: CreateRepoInput): Promise<GitRepoInfo> {
    const login = this.cachedLogin ?? (await this.getUserInfo()).login;
    const body = JSON.stringify({
      name: input.name,
      description: input.description ?? "",
      private: input.isPrivate ?? true,
      auto_init: true,
      default_branch: "main"
    });

    const created =
      input.organization === login
        ? await this.request<{
            id: number;
            name: string;
            full_name: string;
            default_branch?: string;
            html_url: string;
            private?: boolean;
          }>("/user/repos", { method: "POST", body })
        : await this.request<{
            id: number;
            name: string;
            full_name: string;
            default_branch?: string;
            html_url: string;
            private?: boolean;
          }>(`/orgs/${encodeURIComponent(input.organization)}/repos`, { method: "POST", body });

    return {
      id: String(created.id),
      name: created.name,
      fullName: created.full_name,
      defaultBranch: created.default_branch || "main",
      url: created.html_url,
      isPrivate: Boolean(created.private)
    };
  }

  async listBranches(repoRef: GitRepoRef): Promise<GitBranchInfo[]> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    const [repoMeta, branches] = await Promise.all([
      this.request<{ default_branch?: string }>(`/repos/${owner}/${repo}`),
      this.request<Array<{ name: string; commit: { id: string } }>>(
        `/repos/${owner}/${repo}/branches?limit=100`
      )
    ]);
    const def = repoMeta.default_branch || "main";
    return branches.map((b) => ({
      name: b.name,
      sha: b.commit.id,
      isDefault: b.name === def
    }));
  }

  async getTree(repoRef: GitRepoRef, branch: string): Promise<GitTreeEntry[]> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    try {
      const data = await this.request<{
        tree?: Array<{ path: string; type: string; sha: string; size?: number }>;
      }>(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=true&per_page=1000`);
      return (data.tree ?? [])
        .filter((i) => Boolean(i.path))
        .map((i) => ({
          path: i.path,
          type: i.type === "tree" ? "tree" : "blob",
          sha: i.sha,
          size: i.size
        }));
    } catch (err) {
      if (err instanceof GitProviderError && (err.statusCode === 404 || err.statusCode === 409)) {
        return [];
      }
      throw err;
    }
  }

  async getFiles(
    repoRef: GitRepoRef,
    branch: string,
    paths: string[]
  ): Promise<Record<string, string | null>> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    const result: Record<string, string | null> = {};

    for (const filePath of paths) {
      const cleanPath = filePath.replace(/^\/+/, "");
      const encodedPath = cleanPath.split("/").map(encodeURIComponent).join("/");
      try {
        const data = await this.request<{ type?: string; content?: string }>(
          `/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
        );
        if (data.type === "file" && typeof data.content === "string") {
          result[cleanPath] = Buffer.from(data.content, "base64").toString("utf8");
        } else {
          result[cleanPath] = null;
        }
      } catch (err) {
        if (err instanceof GitProviderError && err.statusCode === 404) {
          result[cleanPath] = null;
        } else {
          throw err;
        }
      }
    }
    return result;
  }

  async createBranch(
    repoRef: GitRepoRef,
    fromBranch: string,
    newBranch: string
  ): Promise<GitBranchInfo> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    const created = await this.request<{ name: string; commit?: { id?: string } }>(
      `/repos/${owner}/${repo}/branches`,
      {
        method: "POST",
        body: JSON.stringify({
          new_branch_name: newBranch,
          old_branch_name: fromBranch
        })
      }
    );
    return {
      name: created.name,
      sha: created.commit?.id ?? "",
      isDefault: false
    };
  }

  async commitFiles(
    repoRef: GitRepoRef,
    branch: string,
    message: string,
    changes: GitFileChange[]
  ): Promise<{ commitSha: string; url?: string }> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);

    const existingTree = await this.getTree(repoRef, branch);
    const existingShaMap = new Map(
      existingTree.filter((e) => e.type === "blob" && e.sha).map((e) => [e.path, e.sha!])
    );

    const files = changes
      .map((c) => {
        const cleanPath = c.path.replace(/^\/+/, "");
        const existingSha = existingShaMap.get(cleanPath);
        if (c.delete) {
          if (!existingSha) return null;
          return { operation: "delete", path: cleanPath, sha: existingSha };
        }
        const b64 = Buffer.from(c.content, "utf8").toString("base64");
        if (existingSha) {
          return { operation: "update", path: cleanPath, content: b64, sha: existingSha };
        }
        return { operation: "create", path: cleanPath, content: b64 };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (files.length === 0) {
      return { commitSha: "no-changes" };
    }

    const BATCH_SIZE = 50;
    let lastCommitSha = "";
    let lastUrl: string | undefined;

    for (let i = 0; i < files.length; i += BATCH_SIZE) {
      const batch = files.slice(i, i + BATCH_SIZE);
      const batchMsg =
        files.length > BATCH_SIZE
          ? `${message} (part ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(files.length / BATCH_SIZE)})`
          : message;
      const res = await this.request<{ commit?: { sha?: string; html_url?: string } }>(
        `/repos/${owner}/${repo}/contents`,
        {
          method: "POST",
          body: JSON.stringify({
            branch,
            message: batchMsg,
            files: batch
          })
        }
      );
      lastCommitSha = res.commit?.sha ?? lastCommitSha;
      lastUrl = res.commit?.html_url ?? lastUrl;
    }

    return {
      commitSha: lastCommitSha,
      url: lastUrl
    };
  }

  async createPullRequest(
    repoRef: GitRepoRef,
    input: CreatePullRequestInput
  ): Promise<GitPullRequestInfo> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    const pr = await this.request<{
      id: number;
      number: number;
      title: string;
      head: { ref: string };
      base: { ref: string };
      html_url: string;
      state: string;
      merged?: boolean;
    }>(`/repos/${owner}/${repo}/pulls`, {
      method: "POST",
      body: JSON.stringify({
        title: input.title,
        body: input.description,
        head: input.sourceBranch,
        base: input.targetBranch
      })
    });

    return {
      providerPrId: String(pr.id),
      prNumber: pr.number,
      title: pr.title,
      sourceBranch: pr.head.ref,
      targetBranch: pr.base.ref,
      url: pr.html_url,
      status: pr.merged ? "merged" : pr.state === "open" ? "open" : "closed"
    };
  }

  async getPullRequestStatus(
    repoRef: GitRepoRef,
    prNumberOrId: string
  ): Promise<GitPullRequestInfo> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    const pr = await this.request<{
      id: number;
      number: number;
      title: string;
      head: { ref: string };
      base: { ref: string };
      html_url: string;
      state: string;
      merged?: boolean;
    }>(`/repos/${owner}/${repo}/pulls/${encodeURIComponent(prNumberOrId)}`);

    return {
      providerPrId: String(pr.id),
      prNumber: pr.number,
      title: pr.title,
      sourceBranch: pr.head.ref,
      targetBranch: pr.base.ref,
      url: pr.html_url,
      status: pr.merged ? "merged" : pr.state === "open" ? "open" : "closed"
    };
  }

  async getCommitHistory(
    repoRef: GitRepoRef,
    branch: string,
    limit = 20
  ): Promise<GitCommitSummary[]> {
    const owner = encodeURIComponent(repoRef.organization);
    const repo = encodeURIComponent(repoRef.repository);
    const data = await this.request<
      Array<{
        sha: string;
        html_url?: string;
        commit: {
          message: string;
          author?: { name?: string; email?: string; date?: string };
        };
      }>
    >(`/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&limit=${limit}`);

    return data.map((c) => ({
      sha: c.sha,
      message: c.commit.message,
      authorName: c.commit.author?.name ?? "unknown",
      authorEmail: c.commit.author?.email ?? "",
      authoredAt: c.commit.author?.date ?? "",
      url: c.html_url
    }));
  }
}

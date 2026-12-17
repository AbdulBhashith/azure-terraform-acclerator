import { Octokit } from "@octokit/rest";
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

function mapOctokitError(err: unknown, context: string): GitProviderError {
  const e = err as { status?: number; message?: string };
  const status = typeof e.status === "number" ? e.status : 502;
  return new GitProviderError("github", `${context}: ${e.message ?? "GitHub API error"}`, status);
}

export class GitHubAdapter implements GitProviderAdapter {
  private readonly octokit: Octokit;
  private readonly authMethod: GitAuthMethod;
  private cachedUserLogin: string | null = null;

  constructor(options: { token: string; baseUrl?: string; authMethod: GitAuthMethod }) {
    this.authMethod = options.authMethod;
    this.octokit = new Octokit({
      auth: options.token,
      baseUrl: options.baseUrl || "https://api.github.com",
      userAgent: "tfai-enterprise-platform/0.1"
    });
  }

  private async getLogin(): Promise<string> {
    if (this.cachedUserLogin) return this.cachedUserLogin;
    const { data } = await this.octokit.rest.users.getAuthenticated();
    this.cachedUserLogin = data.login;
    return data.login;
  }

  async validateConnection(): Promise<GitConnectionValidationResult> {
    try {
      const res = await this.octokit.rest.users.getAuthenticated();
      this.cachedUserLogin = res.data.login;
      const rawScopes = res.headers["x-oauth-scopes"] ?? "";
      const scopes = String(rawScopes)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        valid: true,
        provider: "github",
        authMethod: this.authMethod,
        authenticatedIdentity: res.data.login,
        scopes,
        message: `Authenticated as ${res.data.login}`
      };
    } catch (err) {
      throw mapOctokitError(err, "GitHub authentication validation failed");
    }
  }

  async listOrganizations(): Promise<GitOrgInfo[]> {
    try {
      const [orgsRes, userRes] = await Promise.all([
        this.octokit.rest.orgs.listForAuthenticatedUser({ per_page: 100 }),
        this.octokit.rest.users.getAuthenticated()
      ]);
      const orgs: GitOrgInfo[] = orgsRes.data.map((o) => ({
        id: String(o.id),
        name: o.login,
        url: o.url
      }));
      if (!orgs.some((o) => o.name === userRes.data.login)) {
        orgs.unshift({
          id: String(userRes.data.id),
          name: userRes.data.login,
          url: userRes.data.html_url
        });
      }
      return orgs;
    } catch (err) {
      throw mapOctokitError(err, "Failed to list GitHub organizations");
    }
  }

  async listProjects(): Promise<GitProjectInfo[]> {
    return [];
  }

  async listRepositories(organization: string): Promise<GitRepoInfo[]> {
    try {
      const login = await this.getLogin().catch(() => "");
      const repos =
        organization === login
          ? (
              await this.octokit.rest.repos.listForAuthenticatedUser({
                affiliation: "owner",
                per_page: 100
              })
            ).data
          : (await this.octokit.rest.repos.listForOrg({ org: organization, per_page: 100 })).data;

      return repos.map((r) => ({
        id: String(r.id),
        name: r.name,
        fullName: r.full_name,
        defaultBranch: r.default_branch ?? "main",
        url: r.html_url,
        isPrivate: Boolean(r.private)
      }));
    } catch (err) {
      throw mapOctokitError(err, `Failed to list repositories for '${organization}'`);
    }
  }

  async createRepository(input: CreateRepoInput): Promise<GitRepoInfo> {
    try {
      const login = await this.getLogin().catch(() => "");
      const res =
        input.organization === login
          ? await this.octokit.rest.repos.createForAuthenticatedUser({
              name: input.name,
              description: input.description,
              private: input.isPrivate ?? true,
              auto_init: true
            })
          : await this.octokit.rest.repos.createInOrg({
              org: input.organization,
              name: input.name,
              description: input.description,
              private: input.isPrivate ?? true,
              auto_init: true
            });

      return {
        id: String(res.data.id),
        name: res.data.name,
        fullName: res.data.full_name,
        defaultBranch: res.data.default_branch ?? "main",
        url: res.data.html_url,
        isPrivate: Boolean(res.data.private)
      };
    } catch (err) {
      throw mapOctokitError(err, `Failed to create repository '${input.name}'`);
    }
  }

  async listBranches(repoRef: GitRepoRef): Promise<GitBranchInfo[]> {
    try {
      const [repoMeta, branchesRes] = await Promise.all([
        this.octokit.rest.repos.get({
          owner: repoRef.organization,
          repo: repoRef.repository
        }),
        this.octokit.rest.repos.listBranches({
          owner: repoRef.organization,
          repo: repoRef.repository,
          per_page: 100
        })
      ]);
      const def = repoMeta.data.default_branch;
      return branchesRes.data.map((b) => ({
        name: b.name,
        sha: b.commit.sha,
        isDefault: b.name === def
      }));
    } catch (err) {
      throw mapOctokitError(err, `Failed to list branches for '${repoRef.repository}'`);
    }
  }

  async getTree(repoRef: GitRepoRef, branch: string): Promise<GitTreeEntry[]> {
    try {
      const ref = await this.octokit.rest.git.getRef({
        owner: repoRef.organization,
        repo: repoRef.repository,
        ref: `heads/${branch}`
      });
      const commit = await this.octokit.rest.git.getCommit({
        owner: repoRef.organization,
        repo: repoRef.repository,
        commit_sha: ref.data.object.sha
      });
      const tree = await this.octokit.rest.git.getTree({
        owner: repoRef.organization,
        repo: repoRef.repository,
        tree_sha: commit.data.tree.sha,
        recursive: "true"
      });
      return tree.data.tree
        .filter((item) => Boolean(item.path))
        .map((item) => ({
          path: item.path!,
          type: item.type === "tree" ? "tree" : "blob",
          sha: item.sha,
          size: item.size
        }));
    } catch (err) {
      const e = err as { status?: number };
      if (e.status === 404 || e.status === 409) {
        return [];
      }
      throw mapOctokitError(err, `Failed to inspect tree for '${repoRef.repository}'`);
    }
  }

  async getFiles(
    repoRef: GitRepoRef,
    branch: string,
    paths: string[]
  ): Promise<Record<string, string | null>> {
    const result: Record<string, string | null> = {};
    for (const filePath of paths) {
      const normalized = filePath.replace(/^\/+/, "");
      try {
        const res = await this.octokit.rest.repos.getContent({
          owner: repoRef.organization,
          repo: repoRef.repository,
          path: normalized,
          ref: branch
        });
        if (!Array.isArray(res.data) && res.data.type === "file" && "content" in res.data) {
          result[normalized] = Buffer.from(res.data.content, "base64").toString("utf8");
        } else {
          result[normalized] = null;
        }
      } catch (err) {
        const e = err as { status?: number };
        if (e.status === 404) {
          result[normalized] = null;
        } else {
          throw mapOctokitError(err, `Failed to fetch '${normalized}'`);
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
    try {
      const baseRef = await this.octokit.rest.git.getRef({
        owner: repoRef.organization,
        repo: repoRef.repository,
        ref: `heads/${fromBranch}`
      });
      await this.octokit.rest.git.createRef({
        owner: repoRef.organization,
        repo: repoRef.repository,
        ref: `refs/heads/${newBranch}`,
        sha: baseRef.data.object.sha
      });
      return { name: newBranch, sha: baseRef.data.object.sha, isDefault: false };
    } catch (err) {
      throw mapOctokitError(err, `Failed to create branch '${newBranch}'`);
    }
  }

  async commitFiles(
    repoRef: GitRepoRef,
    branch: string,
    message: string,
    changes: GitFileChange[]
  ): Promise<{ commitSha: string; url?: string }> {
    try {
      const headRef = await this.octokit.rest.git.getRef({
        owner: repoRef.organization,
        repo: repoRef.repository,
        ref: `heads/${branch}`
      });
      const baseCommit = await this.octokit.rest.git.getCommit({
        owner: repoRef.organization,
        repo: repoRef.repository,
        commit_sha: headRef.data.object.sha
      });

      const treeEntries: Array<{
        path: string;
        mode: "100644";
        type: "blob";
        sha: string | null;
      }> = [];
      const BLOB_CONCURRENCY = 15;
      for (let i = 0; i < changes.length; i += BLOB_CONCURRENCY) {
        const chunk = changes.slice(i, i + BLOB_CONCURRENCY);
        const createdChunk = await Promise.all(
          chunk.map(async (change) => {
            const cleanPath = change.path.replace(/^\/+/, "");
            if (change.delete) {
              return {
                path: cleanPath,
                mode: "100644" as const,
                type: "blob" as const,
                sha: null
              };
            }
            const blob = await this.octokit.rest.git.createBlob({
              owner: repoRef.organization,
              repo: repoRef.repository,
              content: Buffer.from(change.content, "utf8").toString("base64"),
              encoding: "base64"
            });
            return {
              path: cleanPath,
              mode: "100644" as const,
              type: "blob" as const,
              sha: blob.data.sha
            };
          })
        );
        treeEntries.push(...createdChunk);
      }

      const newTree = await this.octokit.rest.git.createTree({
        owner: repoRef.organization,
        repo: repoRef.repository,
        base_tree: baseCommit.data.tree.sha,
        tree: treeEntries
      });

      const commit = await this.octokit.rest.git.createCommit({
        owner: repoRef.organization,
        repo: repoRef.repository,
        message,
        tree: newTree.data.sha,
        parents: [headRef.data.object.sha]
      });

      await this.octokit.rest.git.updateRef({
        owner: repoRef.organization,
        repo: repoRef.repository,
        ref: `heads/${branch}`,
        sha: commit.data.sha
      });

      return { commitSha: commit.data.sha, url: commit.data.html_url };
    } catch (err) {
      throw mapOctokitError(err, `Failed to commit files to '${branch}'`);
    }
  }

  async createPullRequest(
    repoRef: GitRepoRef,
    input: CreatePullRequestInput
  ): Promise<GitPullRequestInfo> {
    try {
      const pr = await this.octokit.rest.pulls.create({
        owner: repoRef.organization,
        repo: repoRef.repository,
        title: input.title,
        body: input.description,
        head: input.sourceBranch,
        base: input.targetBranch
      });
      return {
        providerPrId: String(pr.data.id),
        prNumber: pr.data.number,
        title: pr.data.title,
        sourceBranch: pr.data.head.ref,
        targetBranch: pr.data.base.ref,
        url: pr.data.html_url,
        status: pr.data.merged ? "merged" : pr.data.state === "open" ? "open" : "closed"
      };
    } catch (err) {
      throw mapOctokitError(err, "Failed to create GitHub pull request");
    }
  }

  async getPullRequestStatus(
    repoRef: GitRepoRef,
    prNumberOrId: string
  ): Promise<GitPullRequestInfo> {
    try {
      const prNumber = Number.parseInt(prNumberOrId, 10);
      const pr = await this.octokit.rest.pulls.get({
        owner: repoRef.organization,
        repo: repoRef.repository,
        pull_number: prNumber
      });
      return {
        providerPrId: String(pr.data.id),
        prNumber: pr.data.number,
        title: pr.data.title,
        sourceBranch: pr.data.head.ref,
        targetBranch: pr.data.base.ref,
        url: pr.data.html_url,
        status: pr.data.merged ? "merged" : pr.data.state === "open" ? "open" : "closed"
      };
    } catch (err) {
      throw mapOctokitError(err, `Failed to fetch PR #${prNumberOrId}`);
    }
  }

  async getCommitHistory(
    repoRef: GitRepoRef,
    branch: string,
    limit = 20
  ): Promise<GitCommitSummary[]> {
    try {
      const res = await this.octokit.rest.repos.listCommits({
        owner: repoRef.organization,
        repo: repoRef.repository,
        sha: branch,
        per_page: limit
      });
      return res.data.map((c) => ({
        sha: c.sha,
        message: c.commit.message,
        authorName: c.commit.author?.name ?? "unknown",
        authorEmail: c.commit.author?.email ?? "",
        authoredAt: c.commit.author?.date ?? "",
        url: c.html_url
      }));
    } catch (err) {
      throw mapOctokitError(err, `Failed to fetch commits for '${branch}'`);
    }
  }
}

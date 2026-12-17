import type {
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

export interface GitRepoRef {
  organization: string;
  project?: string | null;
  repository: string;
  remoteRepoId?: string | null;
}

export interface CreateRepoInput {
  organization: string;
  project?: string | null;
  name: string;
  description?: string;
  isPrivate?: boolean;
}

export interface CreatePullRequestInput {
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
}

export class GitProviderError extends Error {
  readonly statusCode: number;
  readonly provider: string;

  constructor(provider: string, message: string, statusCode = 502) {
    super(message);
    this.name = "GitProviderError";
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

export interface GitProviderAdapter {
  validateConnection(): Promise<GitConnectionValidationResult>;
  listOrganizations(): Promise<GitOrgInfo[]>;
  listProjects(organization: string): Promise<GitProjectInfo[]>;
  listRepositories(organization: string, project?: string | null): Promise<GitRepoInfo[]>;
  createRepository(input: CreateRepoInput): Promise<GitRepoInfo>;
  listBranches(repoRef: GitRepoRef): Promise<GitBranchInfo[]>;
  getTree(repoRef: GitRepoRef, branch: string): Promise<GitTreeEntry[]>;
  getFiles(
    repoRef: GitRepoRef,
    branch: string,
    paths: string[]
  ): Promise<Record<string, string | null>>;
  createBranch(repoRef: GitRepoRef, fromBranch: string, newBranch: string): Promise<GitBranchInfo>;
  commitFiles(
    repoRef: GitRepoRef,
    branch: string,
    message: string,
    changes: GitFileChange[]
  ): Promise<{ commitSha: string; url?: string }>;
  createPullRequest(
    repoRef: GitRepoRef,
    input: CreatePullRequestInput
  ): Promise<GitPullRequestInfo>;
  getPullRequestStatus(
    repoRef: GitRepoRef,
    prNumberOrId: string
  ): Promise<GitPullRequestInfo>;
  getCommitHistory(
    repoRef: GitRepoRef,
    branch: string,
    limit?: number
  ): Promise<GitCommitSummary[]>;
}

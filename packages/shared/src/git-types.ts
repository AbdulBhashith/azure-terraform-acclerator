import type { GitAuthMethod, GitProviderType } from "./types.js";

export interface GitOrgInfo {
  name: string;
  id: string;
  url: string;
}

export interface GitProjectInfo {
  id: string;
  name: string;
  state: string;
}

export interface GitRepoInfo {
  id: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  url: string;
  isPrivate: boolean;
}

export interface GitBranchInfo {
  name: string;
  sha: string;
  isDefault: boolean;
}

export interface GitTreeEntry {
  path: string;
  type: "blob" | "tree";
  sha?: string;
  size?: number;
}

export interface GitCommitSummary {
  sha: string;
  message: string;
  authorName: string;
  authorEmail: string;
  authoredAt: string;
  url?: string;
}

export interface GitFileChange {
  path: string;
  content: string;
  delete?: boolean;
}

export interface GitPullRequestInfo {
  providerPrId: string;
  prNumber: number;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  url: string;
  status: "open" | "merged" | "abandoned" | "closed";
  mergeStatus?: string;
}

export interface GitConnectionValidationResult {
  valid: boolean;
  provider: GitProviderType;
  authMethod: GitAuthMethod;
  authenticatedIdentity: string;
  scopes: string[];
  message: string;
}

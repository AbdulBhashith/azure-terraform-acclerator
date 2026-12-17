import type {
  AuditLogEntry,
  DashboardSummary,
  EnvironmentConfig,
  ToolchainStatus,
  UserRole
} from "@tfai/shared";

export interface SessionInfo {
  authenticated: boolean;
  user: {
    userId: string;
    email: string;
    displayName: string;
    role: UserRole;
  } | null;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {})
    }
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  getSession: () => apiRequest<SessionInfo>("/api/auth/session"),
  createSession: (payload: { email: string; displayName: string; role: UserRole }) =>
    apiRequest<SessionInfo>("/api/auth/session", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  clearSession: () => apiRequest<{ ok: boolean }>("/api/auth/session", { method: "DELETE" }),
  getDashboard: () => apiRequest<DashboardSummary>("/api/dashboard"),
  getToolchainHealth: () => apiRequest<ToolchainStatus>("/api/system/health"),
  listEnvironments: () => apiRequest<{ environments: EnvironmentConfig[] }>("/api/environments"),
  createEnvironment: (payload: {
    code: string;
    displayName: string;
    requiresApproval: boolean;
    protectedBranchOnly: boolean;
  }) =>
    apiRequest<{ environment: EnvironmentConfig }>("/api/environments", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateEnvironmentApproval: (code: string, requiresApproval: boolean) =>
    apiRequest<{ environment: EnvironmentConfig }>(`/api/environments/${encodeURIComponent(code)}`, {
      method: "PATCH",
      body: JSON.stringify({ requiresApproval })
    }),
  listAuditLogs: () => apiRequest<{ logs: AuditLogEntry[] }>("/api/audit-logs")
};

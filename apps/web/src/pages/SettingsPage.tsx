import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Monitor, Moon, Plus, ShieldCheck, Sun, UserCheck } from "lucide-react";
import {
  deriveAllEnterpriseNames,
  type HierarchyLevel,
  type Level3WorkloadKind,
  type RegionalZone,
  type UserRole
} from "@tfai/shared";
import { api } from "../api/client";
import { useTheme, type ThemePreference } from "../lib/theme";

export function SettingsPage() {
  const qc = useQueryClient();
  const { preference, systemTheme, setThemePreference } = useTheme();
  const sessionQuery = useQuery({ queryKey: ["session"], queryFn: api.getSession });
  const envQuery = useQuery({ queryKey: ["environments"], queryFn: api.listEnvironments });

  const [email, setEmail] = useState("platform-admin@enterprise.local");
  const [displayName, setDisplayName] = useState("Enterprise Platform Admin");
  const [role, setRole] = useState<UserRole>("admin");

  const [newCode, setNewCode] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newApproval, setNewApproval] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [level, setLevel] = useState<Exclude<HierarchyLevel, "shared">>("level3");
  const [workloadKind, setWorkloadKind] = useState<Level3WorkloadKind>("ai-agent");
  const [appName, setAppName] = useState("terasmus");
  const [region, setRegion] = useState<RegionalZone>("asia");
  const [envCode, setEnvCode] = useState("dev");

  const loginMutation = useMutation({
    mutationFn: api.createSession,
    onSuccess: () => {
      sessionStorage.removeItem("tfai_manual_signout");
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setErrorMsg(e.message)
  });

  const logoutMutation = useMutation({
    mutationFn: api.clearSession,
    onSuccess: () => {
      sessionStorage.setItem("tfai_manual_signout", "1");
      void qc.invalidateQueries({ queryKey: ["session"] });
    }
  });

  const createEnvMutation = useMutation({
    mutationFn: api.createEnvironment,
    onSuccess: () => {
      setNewCode("");
      setNewDisplay("");
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["environments"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setErrorMsg(e.message)
  });

  let derivedPreview: ReturnType<typeof deriveAllEnterpriseNames> | { error: string };
  try {
    derivedPreview = deriveAllEnterpriseNames({
      level,
      region,
      workloadKind: level === "level3" ? workloadKind : undefined,
      application: level === "level3" ? appName : undefined,
      environment: envCode
    });
  } catch (err) {
    derivedPreview = { error: (err as Error).message };
  }

  const themeOptions: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
    { value: "system", label: `System (Currently ${systemTheme})`, icon: Monitor },
    { value: "light", label: "Light (Warm Alabaster)", icon: Sun },
    { value: "dark", label: "Dark (Obsidian)", icon: Moon }
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-editorial text-3xl font-medium tracking-tight" style={{ color: "var(--text-primary)" }}>
          Environments, Appearance &amp; RBAC
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
          Manage enterprise environments, RBAC session identity, console theme, and test naming
          and Terraform state-key rules.
        </p>
      </div>

      {errorMsg && (
        <div
          className="surface-card px-4 py-3 text-sm"
          style={{
            borderColor: "var(--accent-danger)",
            backgroundColor: "var(--accent-danger-soft)",
            color: "var(--accent-danger)"
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Three-State Appearance Control per Modern Web Guidance */}
      <section className="surface-card p-5">
        <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
          Console Appearance
        </h2>
        <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
          Follows your OS color scheme by default, or pin Light / Dark mode explicitly.
        </p>
        <div className="mt-3 flex flex-wrap gap-2.5">
          {themeOptions.map((opt) => {
            const Icon = opt.icon;
            const active = preference === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setThemePreference(opt.value)}
                className={active ? "btn-primary" : "btn-secondary"}
              >
                <Icon className="h-3.5 w-3.5" /> {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="surface-card p-5">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5" style={{ color: "var(--accent-primary)" }} />
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Control Plane Session &amp; RBAC
            </h2>
          </div>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Development session switcher (signed HTTP-only cookie). In production, only Entra ID /
            GitHub OAuth SSO sessions are accepted.
          </p>

          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              loginMutation.mutate({ email, displayName, role });
            }}
          >
            <div>
              <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Work Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Display Name
                </label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="input-material mt-1 w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  RBAC Role
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="input-material mt-1 w-full"
                >
                  <option value="admin">admin</option>
                  <option value="platform_engineer">platform_engineer</option>
                  <option value="developer">developer</option>
                  <option value="reviewer">reviewer</option>
                  <option value="viewer">viewer</option>
                </select>
              </div>
            </div>
            <div className="flex items-center gap-3 pt-1">
              <button type="submit" disabled={loginMutation.isPending} className="btn-primary">
                {sessionQuery.data?.authenticated ? "Switch Session" : "Sign In"}
              </button>
              {sessionQuery.data?.authenticated && (
                <button
                  type="button"
                  onClick={() => logoutMutation.mutate()}
                  className="btn-secondary"
                >
                  Sign Out
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="surface-card p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" style={{ color: "var(--accent-success)" }} />
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Enterprise Environments
            </h2>
          </div>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Production (<code style={{ color: "var(--accent-warning)" }}>prd</code>) approval controls
            are policy locked and cannot be disabled.
          </p>

          <div className="mt-4 space-y-2">
            {envQuery.data?.environments.map((env) => (
              <div
                key={env.id}
                className="surface-inset flex items-center justify-between px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold uppercase" style={{ color: "var(--text-primary)" }}>
                    {env.code}
                  </span>
                  <span className="ml-2" style={{ color: "var(--text-secondary)" }}>
                    {env.displayName}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {env.isLockedApproval && (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: "var(--accent-warning-soft)",
                        color: "var(--accent-warning)"
                      }}
                    >
                      <Lock className="h-3 w-3" /> Approval Locked
                    </span>
                  )}
                  <span
                    className="rounded px-2 py-0.5"
                    style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-secondary)" }}
                  >
                    {env.requiresApproval ? "Approval Gate" : "Auto-Plan/Apply"}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <form
            className="mt-4 flex flex-wrap items-end gap-2 border-t pt-4"
            style={{ borderColor: "var(--border-subtle)" }}
            onSubmit={(e) => {
              e.preventDefault();
              createEnvMutation.mutate({
                code: newCode,
                displayName: newDisplay,
                requiresApproval: newApproval,
                protectedBranchOnly: newApproval
              });
            }}
          >
            <div className="w-24">
              <label className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                Code
              </label>
              <input
                placeholder="sit"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>
            <div className="min-w-40 flex-1">
              <label className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                Display Name
              </label>
              <input
                placeholder="System Integration (SIT)"
                value={newDisplay}
                onChange={(e) => setNewDisplay(e.target.value)}
                className="input-material mt-1 w-full"
              />
            </div>
            <label className="flex items-center gap-1.5 pb-2 text-xs" style={{ color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={newApproval}
                onChange={(e) => setNewApproval(e.target.checked)}
              />
              Approval Gate
            </label>
            <button type="submit" disabled={createEnvMutation.isPending} className="btn-primary">
              <Plus className="h-3.5 w-3.5" /> Add Env
            </button>
          </form>
        </section>
      </div>

      <section className="surface-card p-5">
        <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
          Enterprise Naming &amp; State Key Policy Verifier
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          <div>
            <label className="block text-xs" style={{ color: "var(--text-muted)" }}>Hierarchy Level</label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as Exclude<HierarchyLevel, "shared">)}
              className="input-material mt-1 w-full"
            >
              <option value="level0">Level 0 (Bootstrap)</option>
              <option value="level1">Level 1 (Governance)</option>
              <option value="level2">Level 2 (Regional)</option>
              <option value="platform_ai_gateway">Platform AI Gateway</option>
              <option value="level3">Level 3 (Workload)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs" style={{ color: "var(--text-muted)" }}>Workload Kind</label>
            <select
              disabled={level !== "level3"}
              value={workloadKind}
              onChange={(e) => setWorkloadKind(e.target.value as Level3WorkloadKind)}
              className="input-material mt-1 w-full"
            >
              <option value="ai-agent">ai-agent</option>
              <option value="ai-ml">ai-ml</option>
              <option value="ai-rag">ai-rag</option>
              <option value="app">app</option>
            </select>
          </div>
          <div>
            <label className="block text-xs" style={{ color: "var(--text-muted)" }}>Application</label>
            <input
              disabled={level !== "level3"}
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="input-material mt-1 w-full"
            />
          </div>
          <div>
            <label className="block text-xs" style={{ color: "var(--text-muted)" }}>Region</label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionalZone)}
              className="input-material mt-1 w-full"
            >
              <option value="asia">asia</option>
              <option value="americas">americas</option>
              <option value="australia">australia</option>
            </select>
          </div>
          <div>
            <label className="block text-xs" style={{ color: "var(--text-muted)" }}>Environment</label>
            <input
              value={envCode}
              onChange={(e) => setEnvCode(e.target.value)}
              className="input-material mt-1 w-full"
            />
          </div>
        </div>

        <div className="surface-inset mt-4 p-4 font-mono text-xs">
          {"error" in derivedPreview ? (
            <span style={{ color: "var(--accent-danger)" }}>{derivedPreview.error}</span>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <span style={{ color: "var(--text-muted)" }}>Repository: </span>
                <span style={{ color: "var(--accent-success)" }}>{derivedPreview.repositoryName}</span>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)" }}>Pipeline: </span>
                <span style={{ color: "var(--accent-primary)" }}>{derivedPreview.pipelineName}</span>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)" }}>Variable Group: </span>
                <span style={{ color: "var(--accent-warning)" }}>{derivedPreview.variableGroupName}</span>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)" }}>State Key: </span>
                <span style={{ color: "var(--accent-purple)" }}>{derivedPreview.stateKey}</span>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

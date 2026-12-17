import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, ShieldCheck, UserCheck } from "lucide-react";
import { deriveAllEnterpriseNames, type HierarchyLevel, type Level3WorkloadKind, type RegionalZone, type UserRole } from "@tfai/shared";
import { api } from "../api/client";

export function SettingsPage() {
  const qc = useQueryClient();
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
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setErrorMsg(e.message)
  });

  const logoutMutation = useMutation({
    mutationFn: api.clearSession,
    onSuccess: () => {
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

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">Environments, Governance &amp; RBAC</h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage enterprise deployment environments, verify RBAC permissions, and preview immutable
          naming &amp; Terraform state key rules.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Control Plane Session &amp; RBAC</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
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
              <label className="block text-xs font-medium text-slate-300">Work Email</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300">Display Name</label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300">RBAC Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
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
              <button
                type="submit"
                disabled={loginMutation.isPending}
                className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
              >
                {sessionQuery.data?.authenticated ? "Switch Session" : "Sign In"}
              </button>
              {sessionQuery.data?.authenticated && (
                <button
                  type="button"
                  onClick={() => logoutMutation.mutate()}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
                >
                  Sign Out
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">Enterprise Environments</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Production (<code className="text-amber-300">prd</code>) approval controls are policy
            locked and cannot be disabled.
          </p>

          <div className="mt-4 space-y-2">
            {envQuery.data?.environments.map((env) => (
              <div
                key={env.id}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold uppercase text-white">{env.code}</span>
                  <span className="ml-2 text-slate-400">{env.displayName}</span>
                </div>
                <div className="flex items-center gap-2">
                  {env.isLockedApproval && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
                      <Lock className="h-3 w-3" /> Approval Locked
                    </span>
                  )}
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                    {env.requiresApproval ? "Approval Gate" : "Auto-Plan/Apply"}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <form
            className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-800 pt-4"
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
              <label className="block text-[11px] text-slate-400">Code</label>
              <input
                placeholder="sit"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div className="min-w-40 flex-1">
              <label className="block text-[11px] text-slate-400">Display Name</label>
              <input
                placeholder="System Integration (SIT)"
                value={newDisplay}
                onChange={(e) => setNewDisplay(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <label className="flex items-center gap-1.5 pb-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={newApproval}
                onChange={(e) => setNewApproval(e.target.checked)}
              />
              Approval Gate
            </label>
            <button
              type="submit"
              disabled={createEnvMutation.isPending}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" /> Add Env
            </button>
          </form>
        </section>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-base font-semibold text-white">
          Enterprise Naming &amp; State Key Policy Verifier
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          <div>
            <label className="block text-xs text-slate-400">Hierarchy Level</label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as Exclude<HierarchyLevel, "shared">)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              <option value="level0">Level 0 (Bootstrap)</option>
              <option value="level1">Level 1 (Governance)</option>
              <option value="level2">Level 2 (Regional)</option>
              <option value="platform_ai_gateway">Platform AI Gateway</option>
              <option value="level3">Level 3 (Workload)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Workload Kind</label>
            <select
              disabled={level !== "level3"}
              value={workloadKind}
              onChange={(e) => setWorkloadKind(e.target.value as Level3WorkloadKind)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white disabled:opacity-40"
            >
              <option value="ai-agent">ai-agent</option>
              <option value="ai-ml">ai-ml</option>
              <option value="ai-rag">ai-rag</option>
              <option value="app">app</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Application</label>
            <input
              disabled={level !== "level3"}
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white disabled:opacity-40"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400">Region</label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value as RegionalZone)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              <option value="asia">asia</option>
              <option value="americas">americas</option>
              <option value="australia">australia</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400">Environment</label>
            <input
              value={envCode}
              onChange={(e) => setEnvCode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            />
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs">
          {"error" in derivedPreview ? (
            <span className="text-rose-400">{derivedPreview.error}</span>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <span className="text-slate-500">Repository: </span>
                <span className="text-emerald-300">{derivedPreview.repositoryName}</span>
              </div>
              <div>
                <span className="text-slate-500">Pipeline: </span>
                <span className="text-sky-300">{derivedPreview.pipelineName}</span>
              </div>
              <div>
                <span className="text-slate-500">Variable Group: </span>
                <span className="text-amber-300">{derivedPreview.variableGroupName}</span>
              </div>
              <div>
                <span className="text-slate-500">State Key: </span>
                <span className="text-purple-300">{derivedPreview.stateKey}</span>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

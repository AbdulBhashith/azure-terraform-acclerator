import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Blocks,
  Bot,
  Cloud,
  FolderGit2,
  GitBranch,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogIn,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import { api } from "../api/client";

const NAV_GROUPS = [
  {
    label: "Start Here",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard },
      { to: "/onboarding", label: "Setup Wizard", icon: Sparkles }
    ]
  },
  {
    label: "Build Infrastructure",
    items: [
      { to: "/catalog", label: "AVM Catalog", icon: Blocks },
      { to: "/workloads", label: "Generate Terraform", icon: FolderGit2 },
      { to: "/ai-landing-zone", label: "AI Landing Zone", icon: Bot },
      { to: "/landing-zones", label: "Landing Zones (L0–L3)", icon: Layers }
    ]
  },
  {
    label: "Deliver & Govern",
    items: [
      { to: "/git", label: "Git & Pull Requests", icon: GitBranch },
      { to: "/deployments", label: "Pipelines & Deploy", icon: Rocket },
      { to: "/settings", label: "Environments & RBAC", icon: Settings }
    ]
  }
];

export function Layout() {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const sessionQuery = useQuery({ queryKey: ["session"], queryFn: api.getSession });
  const healthQuery = useQuery({ queryKey: ["toolchain-health"], queryFn: api.getToolchainHealth });
  const dashQuery = useQuery({ queryKey: ["dashboard"], queryFn: api.getDashboard });
  const aiConfigQuery = useQuery({
    queryKey: ["ai-assistant-config"],
    queryFn: api.getAiAssistantConfig
  });

  const quickLoginMutation = useMutation({
    mutationFn: () =>
      api.createSession({
        email: "platform-admin@enterprise.local",
        displayName: "Platform Admin",
        role: "admin"
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    }
  });

  const user = sessionQuery.data?.user;
  const gitCount = dashQuery.data?.gitConnections.length ?? 0;
  const azCount = dashQuery.data?.azureConnections.length ?? 0;
  const aiConfigured = Boolean(aiConfigQuery.data?.configured);
  const tfOk = healthQuery.data?.terraform.available;

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-slate-900/80">
        <div className="flex items-center gap-3 border-b border-slate-800/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500/30 to-indigo-500/20 text-sky-300 ring-1 ring-sky-500/40">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">Azure TFAI</div>
            <div className="text-[11px] text-slate-400">AVM &amp; AI Landing Zones</div>
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.label}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const showSetupBadge = item.to === "/onboarding" && gitCount === 0;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === "/"}
                      className={({ isActive }) =>
                        `flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                          isActive
                            ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
                            : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                        }`
                      }
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {showSetupBadge && (
                        <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          Start
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="space-y-2 border-t border-slate-800/80 p-3.5 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Terraform &amp; HCL Engine</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                tfOk ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {tfOk ? "Ready" : "Checking"}
            </span>
          </div>
          <div className="rounded-lg bg-slate-950/80 p-2.5 ring-1 ring-slate-800">
            {user ? (
              <div>
                <div className="truncate font-medium text-slate-200">{user.displayName}</div>
                <div className="mt-0.5 flex items-center justify-between text-slate-400">
                  <span className="truncate text-[11px]">{user.email}</span>
                  <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                    {user.role}
                  </span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => quickLoginMutation.mutate()}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
              >
                <LogIn className="h-3.5 w-3.5" /> Quick Sign In (Admin)
              </button>
            )}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-950/90 px-6 py-3 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => navigate("/onboarding?step=git")}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition ${
                gitCount > 0
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              {gitCount > 0
                ? `Git Connected (${gitCount})`
                : "1. Connect GitHub / ADO (Primary)"}
            </button>

            <button
              type="button"
              onClick={() => navigate("/onboarding?step=azure")}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition ${
                azCount > 0
                  ? "border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
                  : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              {azCount > 0 ? `Azure Sub (${azCount})` : "2. Azure Sub (Optional)"}
            </button>

            <button
              type="button"
              onClick={() => navigate("/onboarding?step=ai")}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 transition ${
                aiConfigured
                  ? "border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20"
                  : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {aiConfigured ? "AI Key Active" : "3. AI API Key (Optional)"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("/workloads")}
              className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
            >
              + Generate Terraform
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl p-6 lg:p-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

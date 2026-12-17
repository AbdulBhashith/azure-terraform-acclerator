import { NavLink, Outlet } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Blocks,
  Bot,
  FolderGit2,
  GitBranch,
  Layers,
  LayoutDashboard,
  Rocket,
  ServerCog,
  Settings,
  ShieldCheck
} from "lucide-react";
import { api } from "../api/client";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/onboarding", label: "Platform Bootstrap", icon: ServerCog },
  { to: "/landing-zones", label: "Landing Zones (L0-L3)", icon: Layers },
  { to: "/catalog", label: "AVM Resource Catalog", icon: Blocks },
  { to: "/workloads", label: "Workloads & Codegen", icon: FolderGit2 },
  { to: "/ai-landing-zone", label: "AI Landing Zone", icon: Bot },
  { to: "/git", label: "Git & Pull Requests", icon: GitBranch },
  { to: "/deployments", label: "Pipelines & Deployments", icon: Rocket },
  { to: "/settings", label: "Environments & RBAC", icon: Settings }
];

export function Layout() {
  const sessionQuery = useQuery({ queryKey: ["session"], queryFn: api.getSession });
  const healthQuery = useQuery({ queryKey: ["toolchain-health"], queryFn: api.getToolchainHealth });

  const user = sessionQuery.data?.user;
  const tfOk = healthQuery.data?.terraform.available;

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="flex w-68 shrink-0 flex-col border-r border-slate-800/80 bg-slate-900/70">
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">Azure TFAI</div>
            <div className="text-[11px] text-slate-400">CAF + AVM + AI Landing Zone</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
                      : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100"
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-slate-800 p-4 text-xs">
          <div className="flex items-center justify-between text-slate-400">
            <span>Terraform CLI</span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                tfOk ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {tfOk ? "Ready" : "Checking"}
            </span>
          </div>
          <div className="rounded-lg bg-slate-950/70 p-2.5 ring-1 ring-slate-800">
            {user ? (
              <div>
                <div className="truncate font-medium text-slate-200">{user.displayName}</div>
                <div className="mt-0.5 flex items-center justify-between text-slate-400">
                  <span className="truncate">{user.email}</span>
                  <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-300">
                    {user.role}
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-amber-300">No active session — sign in under Settings</div>
            )}
          </div>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl p-6 lg:p-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

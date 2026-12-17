import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Blocks,
  BookOpen,
  Bot,
  CheckCircle2,
  Cloud,
  FolderGit2,
  GitBranch,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun
} from "lucide-react";
import { api } from "../api/client";
import { useTheme } from "../lib/theme";
import { LoginPage } from "../pages/LoginPage";
import { CommandPalette } from "./CommandPalette";

const ROUTE_TITLES: Record<string, string> = {
  "/": "Overview",
  "/docs": "User Guide & Documentation",
  "/onboarding": "Setup & AVM Modules",
  "/catalog": "AVM Resource Catalog",
  "/workloads": "Level 3 – Workload Studio",
  "/ai-landing-zone": "AI Landing Zone",
  "/landing-zones": "Guided Landing Zones (L0–L2)",
  "/git": "Git & Pull Requests",
  "/deployments": "Pipelines & Deployments",
  "/settings": "Environments & RBAC"
};

const WIDE_ROUTES = new Set(["/workloads", "/ai-landing-zone", "/git", "/catalog", "/landing-zones"]);

export function Layout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const sessionQuery = useQuery({ queryKey: ["session"], queryFn: api.getSession });
  const isAuthenticated = Boolean(sessionQuery.data?.authenticated);

  const healthQuery = useQuery({
    queryKey: ["toolchain-health"],
    queryFn: api.getToolchainHealth,
    enabled: isAuthenticated
  });
  const dashQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: api.getDashboard,
    enabled: isAuthenticated
  });
  const workflowQuery = useQuery({
    queryKey: ["workflow-state"],
    queryFn: api.getWorkflowState,
    enabled: isAuthenticated
  });
  const aiConfigQuery = useQuery({
    queryKey: ["ai-assistant-config"],
    queryFn: api.getAiAssistantConfig,
    enabled: isAuthenticated
  });

  const signOutMutation = useMutation({
    mutationFn: api.clearSession,
    onSuccess: () => {
      sessionStorage.setItem("tfai_manual_signout", "1");
      qc.setQueryData(["session"], { authenticated: false, user: null });
      void qc.invalidateQueries({ queryKey: ["session"] });
    },
    onError: () => {
      qc.setQueryData(["session"], { authenticated: false, user: null });
      void qc.invalidateQueries({ queryKey: ["session"] });
    }
  });

  useEffect(() => {
    const title = ROUTE_TITLES[location.pathname] ?? "Console";
    document.title = `${title} | TFAI Console`;
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (sessionQuery.isLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center text-sm"
        style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-secondary)" }}
      >
        Initializing workspace session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const user = sessionQuery.data?.user;
  const gitCount = dashQuery.data?.gitConnections.length ?? 0;
  const azCount = dashQuery.data?.azureConnections.length ?? 0;
  const aiConfigured = Boolean(aiConfigQuery.data?.configured);
  const tfOk = healthQuery.data?.terraform.available;
  const isWideWorkspace = WIDE_ROUTES.has(location.pathname);

  const stages = workflowQuery.data?.progress.stages ?? [];
  const stageByKey = new Map(stages.map((s) => [s.key, s]));
  const completedStages = stages.filter((s) => s.completed).length;

  const guidedItems = [
    {
      key: "setup",
      to: "/onboarding",
      label: "Setup & AVM Modules",
      icon: Sparkles,
      stageKey: "setup" as const
    },
    {
      key: "level0",
      to: "/landing-zones?stage=level0",
      label: "L0 · Initial Governance",
      icon: Layers,
      stageKey: "level0" as const
    },
    {
      key: "level1",
      to: "/landing-zones?stage=level1",
      label: "L1 · Governance & Providers",
      icon: ShieldCheck,
      stageKey: "level1" as const
    },
    {
      key: "level2",
      to: "/landing-zones?stage=level2",
      label: "L2 · Hub & Spoke Regions",
      icon: Layers,
      stageKey: "level2" as const
    },
    {
      key: "level3",
      to: "/workloads",
      label: "L3 · Workload Studio",
      icon: FolderGit2,
      stageKey: "level3" as const
    }
  ];

  const opsItems = [
    { to: "/catalog", label: "AVM Catalog", icon: Blocks },
    { to: "/ai-landing-zone", label: "AI Landing Zone", icon: Bot },
    { to: "/git", label: "Git & Pull Requests", icon: GitBranch },
    { to: "/deployments", label: "Pipelines & Deploy", icon: Rocket },
    { to: "/settings", label: "Environments & RBAC", icon: Settings }
  ];

  const activeStageParam = new URLSearchParams(location.search).get("stage");

  return (
    <div
      className="flex min-h-screen"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <aside
        className={`flex shrink-0 flex-col border-r transition-[width] duration-200 ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
        style={{ backgroundColor: "var(--bg-sidebar)", borderColor: "var(--border-subtle)" }}
      >
        <div
          className={`flex items-center border-b px-3.5 py-3.5 ${
            sidebarCollapsed ? "justify-center" : "justify-between gap-2"
          }`}
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {!sidebarCollapsed && (
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{
                  backgroundColor: "var(--accent-warm-soft)",
                  color: "var(--accent-warm)",
                  border: "1px solid var(--border-subtle)"
                }}
              >
                <ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div
                  className="font-display truncate text-sm font-bold tracking-tight"
                  style={{ color: "var(--text-primary)" }}
                >
                  TFAI Platform
                </div>
                <div className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                  Azure CAF · AVM · AI LZ
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar (more code space)"}
            className="rounded-md p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <nav aria-label="Primary" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {/* Workspace */}
          <div>
            {!sidebarCollapsed && (
              <div
                className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Workspace
              </div>
            )}
            <div className="space-y-0.5">
              {[
                { to: "/", label: "Overview", icon: LayoutDashboard },
                { to: "/docs", label: "User Guide & Docs", icon: BookOpen }
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`flex items-center rounded-lg py-2 text-[13px] font-medium transition ${
                      sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-2.5"
                    }`}
                    style={({ isActive }) =>
                      isActive
                        ? {
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-primary)",
                            boxShadow: "var(--shadow-card)",
                            border: "1px solid var(--border-subtle)"
                          }
                        : {
                            color: "var(--text-secondary)",
                            border: "1px solid transparent"
                          }
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>

          {/* Guided Sequential Setup & Infrastructure Levels */}
          <div>
            {!sidebarCollapsed && (
              <div className="flex items-center justify-between px-2.5 pb-1.5">
                <span
                  className="text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  Guided Workflow
                </span>
                <span
                  className="tabular-nums text-[10px] font-semibold"
                  style={{ color: "var(--accent-primary)" }}
                >
                  {completedStages}/{stages.length || 5}
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {guidedItems.map((item) => {
                const Icon = item.icon;
                const st = stageByKey.get(item.stageKey);
                const unlocked = st ? st.unlocked : item.stageKey === "setup";
                const completed = st ? st.completed : false;
                const isStageRouteActive =
                  item.to.startsWith("/landing-zones")
                    ? location.pathname === "/landing-zones" &&
                      (activeStageParam === item.stageKey ||
                        (!activeStageParam &&
                          workflowQuery.data?.progress.currentStage === item.stageKey))
                    : location.pathname === item.to;

                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    title={
                      sidebarCollapsed
                        ? item.label
                        : unlocked
                          ? item.label
                          : `${item.label} (Locked until previous stage finishes)`
                    }
                    className={`flex items-center rounded-lg py-2 text-[13px] font-medium transition ${
                      sidebarCollapsed ? "justify-center px-2" : "justify-between gap-2 px-2.5"
                    } ${!unlocked ? "opacity-65" : ""}`}
                    style={
                      isStageRouteActive
                        ? {
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-primary)",
                            boxShadow: "var(--shadow-card)",
                            border: "1px solid var(--border-subtle)"
                          }
                        : {
                            color: unlocked ? "var(--text-secondary)" : "var(--text-muted)",
                            border: "1px solid transparent"
                          }
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!sidebarCollapsed && (
                      <span className="shrink-0">
                        {completed ? (
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-[var(--accent-success)]"
                            aria-label="Completed"
                          />
                        ) : !unlocked ? (
                          <Lock
                            className="h-3.5 w-3.5 text-[var(--text-muted)]"
                            aria-label="Locked"
                          />
                        ) : (
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                            style={{
                              backgroundColor: "var(--accent-primary-soft)",
                              color: "var(--accent-primary)"
                            }}
                          >
                            Next
                          </span>
                        )}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>

          {/* Catalog & Operations */}
          <div>
            {!sidebarCollapsed && (
              <div
                className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Catalog &amp; Delivery
              </div>
            )}
            <div className="space-y-0.5">
              {opsItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`flex items-center rounded-lg py-2 text-[13px] font-medium transition ${
                      sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-2.5"
                    }`}
                    style={({ isActive }) =>
                      isActive
                        ? {
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-primary)",
                            boxShadow: "var(--shadow-card)",
                            border: "1px solid var(--border-subtle)"
                          }
                        : {
                            color: "var(--text-secondary)",
                            border: "1px solid transparent"
                          }
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                );
              })}
            </div>
          </div>
        </nav>

        <div
          className="space-y-2.5 border-t p-2.5 text-xs"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          {!sidebarCollapsed && (
            <div
              className="flex items-center justify-between px-1"
              style={{ color: "var(--text-secondary)" }}
            >
              <span>HCL + Terraform</span>
              <span
                className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium"
                style={{
                  backgroundColor: tfOk ? "var(--accent-success-soft)" : "var(--accent-warning-soft)",
                  color: tfOk ? "var(--accent-success)" : "var(--accent-warning)"
                }}
              >
                {tfOk ? "Ready" : "Checking"}
              </span>
            </div>
          )}
          {!sidebarCollapsed && user && (
            <div className="surface-card space-y-2 p-2.5">
              <div>
                <div className="truncate font-medium" style={{ color: "var(--text-primary)" }}>
                  {user.displayName}
                </div>
                <div
                  className="mt-0.5 flex items-center justify-between"
                  style={{ color: "var(--text-muted)" }}
                >
                  <span className="truncate text-[11px]">{user.email}</span>
                  <span
                    className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                    style={{
                      backgroundColor: "var(--accent-primary-soft)",
                      color: "var(--accent-primary)"
                    }}
                  >
                    {user.role}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => signOutMutation.mutate()}
                className="btn-secondary w-full py-1 text-[11px]"
              >
                <LogOut className="h-3 w-3" aria-hidden="true" /> Sign Out
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-2.5 backdrop-blur-md"
          style={{
            backgroundColor: "color-mix(in srgb, var(--bg-surface) 88%, transparent)",
            borderColor: "var(--border-subtle)"
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="surface-inset flex items-center gap-2.5 px-3 py-1.5 text-xs transition hover:opacity-90"
              style={{ color: "var(--text-secondary)", minWidth: "220px" }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="flex-1 text-left">Jump to resource or stage...</span>
              <kbd
                className="rounded border px-1.5 py-0.5 text-[10px]"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-surface)",
                  color: "var(--text-muted)"
                }}
              >
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => navigate("/onboarding?step=git")}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor:
                  gitCount > 0 ? "var(--accent-success-soft)" : "var(--accent-warm-soft)",
                color: gitCount > 0 ? "var(--accent-success)" : "var(--accent-warm)"
              }}
            >
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              {gitCount > 0 ? `Git Connected (${gitCount})` : "Connect Git"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              className="btn-secondary px-2.5"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {location.pathname !== "/workloads" && (
              <button
                type="button"
                onClick={() => {
                  const stage = workflowQuery.data?.progress.currentStage ?? "setup";
                  if (stage === "setup") navigate("/onboarding");
                  else if (stage === "level3") navigate("/workloads");
                  else navigate(`/landing-zones?stage=${stage}`);
                }}
                className="btn-primary"
              >
                {workflowQuery.data?.progress.currentStage === "level3"
                  ? "+ New Resource"
                  : "Continue Guided Flow →"}
              </button>
            )}
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto">
          <div
            className={`mx-auto px-5 py-6 lg:px-7 ${
              isWideWorkspace ? "max-w-[1720px]" : "max-w-7xl"
            }`}
          >
            <Outlet />
          </div>
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}

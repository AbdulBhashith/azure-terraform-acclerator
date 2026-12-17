import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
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
import { CommandPalette } from "./CommandPalette";

const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard },
      { to: "/onboarding", label: "Setup Wizard", icon: Sparkles }
    ]
  },
  {
    label: "Infrastructure",
    items: [
      { to: "/workloads", label: "Terraform Studio", icon: FolderGit2 },
      { to: "/catalog", label: "AVM Catalog", icon: Blocks },
      { to: "/ai-landing-zone", label: "AI Landing Zone", icon: Bot },
      { to: "/landing-zones", label: "Landing Zones (L0–L3)", icon: Layers }
    ]
  },
  {
    label: "Delivery & Governance",
    items: [
      { to: "/git", label: "Git & Pull Requests", icon: GitBranch },
      { to: "/deployments", label: "Pipelines & Deploy", icon: Rocket },
      { to: "/settings", label: "Environments & RBAC", icon: Settings }
    ]
  }
];

const ROUTE_TITLES: Record<string, string> = {
  "/": "Overview",
  "/onboarding": "Setup Wizard",
  "/catalog": "AVM Resource Catalog",
  "/workloads": "Terraform Studio",
  "/ai-landing-zone": "AI Landing Zone",
  "/landing-zones": "Landing Zones (L0–L3)",
  "/git": "Git & Pull Requests",
  "/deployments": "Pipelines & Deployments",
  "/settings": "Environments & RBAC"
};

const WIDE_ROUTES = new Set(["/workloads", "/ai-landing-zone", "/git", "/catalog"]);

export function Layout() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const autoLoginAttempted = useRef(false);

  const sessionQuery = useQuery({ queryKey: ["session"], queryFn: api.getSession });
  const healthQuery = useQuery({ queryKey: ["toolchain-health"], queryFn: api.getToolchainHealth });
  const dashQuery = useQuery({ queryKey: ["dashboard"], queryFn: api.getDashboard });
  const aiConfigQuery = useQuery({
    queryKey: ["ai-assistant-config"],
    queryFn: api.getAiAssistantConfig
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

  const quickLoginMutation = useMutation({
    mutationFn: () =>
      api.createSession({
        email: "platform-admin@enterprise.local",
        displayName: "Platform Admin",
        role: "admin"
      }),
    onSuccess: () => {
      sessionStorage.removeItem("tfai_manual_signout");
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    }
  });

  // Automatically establish local dev session on first load unless user signed out manually
  useEffect(() => {
    if (
      import.meta.env.DEV &&
      !autoLoginAttempted.current &&
      sessionQuery.data &&
      !sessionQuery.data.authenticated &&
      !sessionStorage.getItem("tfai_manual_signout")
    ) {
      autoLoginAttempted.current = true;
      quickLoginMutation.mutate();
    }
  }, [sessionQuery.data, quickLoginMutation]);

  const user = sessionQuery.data?.user;
  const gitCount = dashQuery.data?.gitConnections.length ?? 0;
  const azCount = dashQuery.data?.azureConnections.length ?? 0;
  const aiConfigured = Boolean(aiConfigQuery.data?.configured);
  const tfOk = healthQuery.data?.terraform.available;
  const isWideWorkspace = WIDE_ROUTES.has(location.pathname);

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
          sidebarCollapsed ? "w-16" : "w-60"
        }`}
        style={{ backgroundColor: "var(--bg-sidebar)", borderColor: "var(--border-subtle)" }}
      >
        <div
          className={`flex items-center border-b px-3 py-3.5 ${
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
                <ShieldCheck className="h-4.5 w-4.5" />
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
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav aria-label="Primary" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!sidebarCollapsed && (
                <div
                  className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const showSetupBadge = item.to === "/onboarding" && gitCount === 0;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === "/"}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={`flex items-center rounded-lg py-2 text-[13px] font-medium transition ${
                        sidebarCollapsed ? "justify-center px-2" : "justify-between px-2.5"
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
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        {!sidebarCollapsed && <span>{item.label}</span>}
                      </span>
                      {!sidebarCollapsed && showSetupBadge && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: "var(--accent-warm-soft)",
                            color: "var(--accent-warm)"
                          }}
                        >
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
          {!sidebarCollapsed && (
            <div className="surface-card p-2.5">
              {user ? (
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
              ) : (
                <button
                  type="button"
                  onClick={() => quickLoginMutation.mutate()}
                  className="btn-primary w-full text-xs"
                >
                  <LogIn className="h-3.5 w-3.5" /> Sign In (Admin)
                </button>
              )}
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
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1 text-left">Jump to resource or setup...</span>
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
              <GitBranch className="h-3.5 w-3.5" />
              {gitCount > 0 ? `Git Ready (${gitCount})` : "1. Connect Git (Primary)"}
            </button>

            <button
              type="button"
              onClick={() => navigate("/onboarding?step=azure")}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor:
                  azCount > 0 ? "var(--accent-primary-soft)" : "var(--bg-surface-subtle)",
                color: azCount > 0 ? "var(--accent-primary)" : "var(--text-secondary)"
              }}
            >
              <Cloud className="h-3.5 w-3.5" />
              {azCount > 0 ? `Azure Sub (${azCount})` : "2. Azure (Optional)"}
            </button>

            <button
              type="button"
              onClick={() => navigate("/onboarding?step=ai")}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: aiConfigured
                  ? "var(--accent-purple-soft)"
                  : "var(--bg-surface-subtle)",
                color: aiConfigured ? "var(--accent-purple)" : "var(--text-secondary)"
              }}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {aiConfigured ? "AI Assist On" : "3. AI Key (Optional)"}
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
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate("/workloads")}
              className="btn-primary"
            >
              + New Resource
            </button>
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

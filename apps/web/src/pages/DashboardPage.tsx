import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Blocks,
  Bot,
  CheckCircle2,
  Cloud,
  Cpu,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  KeyRound,
  Layers,
  Network,
  Rocket,
  ServerCog,
  ShieldAlert
} from "lucide-react";
import { api } from "../api/client";

const QUICK_LAUNCH_SERVICES = [
  {
    title: "Deploy AKS Cluster",
    desc: "AVM Kubernetes cluster with Entra RBAC, private API & OIDC",
    icon: ServerCog,
    to: "/workloads?resource=aks",
    accent: "var(--accent-primary)"
  },
  {
    title: "AI Agent Landing Zone",
    desc: "Foundry, Container Apps/AKS, AI Search & Private VNet",
    icon: Bot,
    to: "/ai-landing-zone",
    accent: "var(--accent-purple)"
  },
  {
    title: "Regional AI Gateway",
    desc: "Shared APIM LLM router with token quotas & telemetry",
    icon: Network,
    to: "/ai-landing-zone",
    accent: "var(--accent-warm)"
  },
  {
    title: "Traditional AI / ML",
    desc: "Azure ML Workspace & Foundry without Agent LZ overhead",
    icon: Cpu,
    to: "/ai-landing-zone",
    accent: "var(--accent-success)"
  },
  {
    title: "Browse AVM Catalog",
    desc: "Explore 16+ pinned official Microsoft Verified Modules",
    icon: Blocks,
    to: "/catalog",
    accent: "var(--accent-primary)"
  },
  {
    title: "CAF Repos (L0–L3)",
    desc: "Initialize Level 0–3 repositories & governance policies",
    icon: Layers,
    to: "/landing-zones",
    accent: "var(--accent-warning)"
  }
];

const CAF_HIERARCHY = [
  {
    level: "Level 0",
    title: "Foundation & Bootstrap",
    repoPattern: "azure-level0-bootstrap",
    purpose: "Remote Terraform state storage, deployment identities, WIF, Key Vault & Log Analytics"
  },
  {
    level: "Level 1",
    title: "Enterprise & AI Governance",
    repoPattern: "azure-level1-governance",
    purpose: "Management groups, RBAC, Azure Policy initiatives, AI model & residency guardrails"
  },
  {
    level: "Level 2",
    title: "Regional Foundation",
    repoPattern: "azure-level2-{americas|asia|australia}",
    purpose: "Regional hub VNets, Azure Firewall, Private DNS zones, VPN/ExpressRoute"
  },
  {
    level: "Platform",
    title: "Regional AI Gateway",
    repoPattern: "azure-platform-ai-gateway-{americas|asia|australia}",
    purpose: "Shared APIM AI Gateway: model routing, token quotas, auth, cost attribution"
  },
  {
    level: "Level 3",
    title: "Workload Landing Zones",
    repoPattern: "azure-level3-{app|ai-agent|ai-ml|ai-rag}-<app>-<region>",
    purpose: "Isolated application, AI Agent Landing Zone, and Traditional AI workload stacks"
  }
];

export function DashboardPage() {
  const navigate = useNavigate();
  const dashQuery = useQuery({ queryKey: ["dashboard"], queryFn: api.getDashboard });
  const healthQuery = useQuery({ queryKey: ["toolchain-health"], queryFn: api.getToolchainHealth });
  const aiQuery = useQuery({ queryKey: ["ai-assistant-config"], queryFn: api.getAiAssistantConfig });

  const data = dashQuery.data;
  const health = healthQuery.data;
  const gitReady = (data?.gitConnections.length ?? 0) > 0;
  const azureReady = (data?.azureConnections.length ?? 0) > 0;
  const aiReady = Boolean(aiQuery.data?.configured);

  const metrics = [
    {
      label: "Git Organizations",
      value: data?.gitConnections.length ?? 0,
      icon: FolderGit2,
      sub: "Azure DevOps & GitHub",
      to: "/onboarding?step=git"
    },
    {
      label: "Azure Subscriptions",
      value: data?.azureConnections.length ?? 0,
      icon: Cloud,
      sub: "Optional until live deploy",
      to: "/onboarding?step=azure"
    },
    {
      label: "Enterprise Repos",
      value: data?.metrics.totalRepositories ?? 0,
      icon: Layers,
      sub: "L0 / L1 / L2 / AI-GW / L3",
      to: "/landing-zones"
    },
    {
      label: "Open Pull Requests",
      value: data?.metrics.pendingPullRequests ?? 0,
      icon: GitPullRequest,
      sub: "Awaiting review & merge",
      to: "/git"
    },
    {
      label: "Regional AI Gateways",
      value: data?.metrics.aiGatewaysCount ?? 0,
      icon: Bot,
      sub: "Americas · Asia · Australia",
      to: "/ai-landing-zone"
    },
    {
      label: "Deployments",
      value: data?.metrics.recentDeployments ?? 0,
      icon: Rocket,
      sub: "Saved plan applies",
      to: "/deployments"
    }
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-3xl font-medium tracking-tight" style={{ color: "var(--text-primary)" }}>
            Azure Infrastructure Control Plane
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm" style={{ color: "var(--text-secondary)" }}>
            Connect GitHub or Azure DevOps first to initialize repositories, optionally attach an
            Azure subscription or AI key, and synthesize validated AVM Terraform with safe AST merges.
          </p>
        </div>
        <div className="surface-card flex items-center gap-2 px-3.5 py-2 text-xs">
          <Activity className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
          <span style={{ color: "var(--text-secondary)" }}>
            Validated Changesets:{" "}
            <strong className="tabular-nums" style={{ color: "var(--text-primary)" }}>
              {data?.metrics.validatedConfigurations ?? 0}
            </strong>
          </span>
        </div>
      </header>

      {/* Setup Path Banner */}
      <section className="surface-elevated p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Guided Onboarding Path
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Git connection is primary for initializing repos; Azure Subscription and AI API Key are
              optional steps you can skip or configure later.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/onboarding?step=git")}
            className="btn-primary"
          >
            Open Setup Wizard <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => navigate("/onboarding?step=git")}
            className="surface-inset p-3.5 text-left transition hover:opacity-90"
            style={
              gitReady
                ? { borderColor: "var(--accent-success)", backgroundColor: "var(--accent-success-soft)" }
                : { borderColor: "var(--accent-warm)", backgroundColor: "var(--accent-warm-soft)" }
            }
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5" style={{ color: "var(--text-primary)" }}>
                <GitBranch className="h-4 w-4" style={{ color: gitReady ? "var(--accent-success)" : "var(--accent-warm)" }} />
                1. Git Provider
              </span>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  color: gitReady ? "var(--accent-success)" : "var(--accent-warm)"
                }}
              >
                {gitReady ? "Ready" : "Primary"}
              </span>
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
              {gitReady
                ? "Connected — ready to initialize enterprise repos"
                : "Connect Azure DevOps or GitHub first"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigate("/onboarding?step=azure")}
            className="surface-inset p-3.5 text-left transition hover:opacity-90"
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5" style={{ color: "var(--text-primary)" }}>
                <Cloud className="h-4 w-4" style={{ color: "var(--accent-primary)" }} /> 2. Azure Sub
              </span>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase"
                style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-muted)" }}
              >
                {azureReady ? "Linked" : "Optional"}
              </span>
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
              Skip for now or configure for live Level 0 bootstrap
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigate("/onboarding?step=ai")}
            className="surface-inset p-3.5 text-left transition hover:opacity-90"
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5" style={{ color: "var(--text-primary)" }}>
                <KeyRound className="h-4 w-4" style={{ color: "var(--accent-purple)" }} /> 3. AI API Key
              </span>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase"
                style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-muted)" }}
              >
                {aiReady ? "Active" : "Optional"}
              </span>
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
              {aiReady
                ? `Enabled (${aiQuery.data?.config?.provider})`
                : "Optional for AI-assisted resource suggestions"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigate("/workloads")}
            className="surface-inset p-3.5 text-left transition hover:opacity-90"
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5" style={{ color: "var(--text-primary)" }}>
                <FolderGit2 className="h-4 w-4" style={{ color: "var(--accent-success)" }} /> 4. Terraform Studio
              </span>
              <ArrowRight className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
            </div>
            <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
              Generate AVM HCL, review AST diff, push PR
            </p>
          </button>
        </div>
      </section>

      {/* AWS Console Style Quick-Launch Service Tiles */}
      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
            Quick-Launch Azure Services &amp; Blueprints
          </h2>
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            Press <kbd className="rounded border px-1 py-0.5 text-[10px]" style={{ borderColor: "var(--border-strong)" }}>Ctrl K</kbd> anywhere
          </span>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {QUICK_LAUNCH_SERVICES.map((svc) => {
            const Icon = svc.icon;
            return (
              <button
                key={svc.title}
                type="button"
                onClick={() => navigate(svc.to)}
                className="surface-card group flex items-start gap-3.5 p-4 text-left transition hover:-translate-y-0.5"
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  style={{ backgroundColor: "var(--bg-surface-subtle)", color: svc.accent }}
                >
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                      {svc.title}
                    </span>
                    <ArrowRight
                      className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100"
                      style={{ color: "var(--accent-primary)" }}
                    />
                  </div>
                  <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                    {svc.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {health?.terraform.archWarning && (
        <div
          className="surface-card flex items-start gap-3 p-4 text-sm"
          style={{
            borderColor: "var(--accent-warning)",
            backgroundColor: "var(--accent-warning-soft)"
          }}
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--accent-warning)" }} />
          <div>
            <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
              Host Toolchain Advisory
            </div>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              {health.terraform.archWarning}
            </p>
          </div>
        </div>
      )}

      {/* Metrics Strip */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.label}
              type="button"
              onClick={() => navigate(m.to)}
              className="surface-card p-5 text-left transition hover:opacity-95"
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-xs font-medium uppercase tracking-wider"
                  style={{ color: "var(--text-muted)" }}
                >
                  {m.label}
                </span>
                <Icon className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
              </div>
              <div
                className="tabular-nums mt-2.5 font-display text-3xl font-bold"
                style={{ color: "var(--text-primary)" }}
              >
                {m.value}
              </div>
              <div className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                {m.sub}
              </div>
            </button>
          );
        })}
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="surface-card p-5 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              CAF &amp; AI Landing Zone Hierarchy
            </h2>
            <span
              className="rounded-md px-2 py-0.5 text-xs font-medium"
              style={{ backgroundColor: "var(--bg-surface-subtle)", color: "var(--text-secondary)" }}
            >
              Isolated Repo + State
            </span>
          </div>
          <div className="mt-4 space-y-2.5">
            {CAF_HIERARCHY.map((item) => (
              <div key={item.level} className="surface-inset p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="rounded px-2 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--accent-primary-soft)",
                        color: "var(--accent-primary)"
                      }}
                    >
                      {item.level}
                    </span>
                    <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                      {item.title}
                    </span>
                  </div>
                  <code
                    className="rounded px-2 py-0.5 text-xs"
                    style={{ backgroundColor: "var(--bg-surface)", color: "var(--accent-success)" }}
                  >
                    {item.repoPattern}
                  </code>
                </div>
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {item.purpose}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-6 lg:col-span-2">
          <div className="surface-card p-5">
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Control Plane Toolchain
            </h2>
            {health ? (
              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <dt style={{ color: "var(--text-secondary)" }}>Node.js Runtime</dt>
                  <dd className="font-mono" style={{ color: "var(--text-primary)" }}>
                    {health.nodeVersion}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt style={{ color: "var(--text-secondary)" }}>Terraform CLI</dt>
                  <dd className="font-mono" style={{ color: "var(--text-primary)" }}>
                    {health.terraform.available ? health.terraform.version : "Missing"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt style={{ color: "var(--text-secondary)" }}>Go HCL AST Engine</dt>
                  <dd className="font-mono font-medium" style={{ color: "var(--accent-success)" }}>
                    {health.hclEngine.built ? "Compiled & Ready" : "Go Ready"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt style={{ color: "var(--text-secondary)" }}>Git CLI</dt>
                  <dd className="font-mono" style={{ color: "var(--text-primary)" }}>
                    {health.git.available ? health.git.version : "Missing"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt style={{ color: "var(--text-secondary)" }}>Azure CLI</dt>
                  <dd className="flex items-center gap-1.5 font-mono" style={{ color: "var(--text-primary)" }}>
                    <span>{health.azCli.version ?? "Missing"}</span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: health.azCli.authenticated
                          ? "var(--accent-success-soft)"
                          : "var(--bg-surface-subtle)",
                        color: health.azCli.authenticated
                          ? "var(--accent-success)"
                          : "var(--text-muted)"
                      }}
                    >
                      {health.azCli.authenticated ? "Signed In" : "Optional"}
                    </span>
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="mt-4 text-xs" style={{ color: "var(--text-muted)" }}>
                Inspecting toolchain...
              </div>
            )}
          </div>

          <div className="surface-card p-5">
            <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
              Approved Environments
            </h2>
            <div className="mt-3 space-y-2">
              {data?.environments.map((env) => (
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
                  {env.requiresApproval ? (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--accent-warning-soft)",
                        color: "var(--accent-warning)"
                      }}
                    >
                      <ShieldAlert className="h-3 w-3" />
                      {env.isLockedApproval ? "Locked" : "Approval"}
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--accent-success-soft)",
                        color: "var(--accent-success)"
                      }}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      Standard
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className="surface-card p-5">
        <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
          Recent Platform Audit Trail
        </h2>
        {data?.recentAuditLogs.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Recent security and deployment audit log events</caption>
              <thead className="border-b" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Timestamp</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Actor</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Action</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Target</th>
                  <th scope="col" className="py-2 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                {data.recentAuditLogs.map((log) => (
                  <tr key={log.id} style={{ color: "var(--text-secondary)" }}>
                    <td className="tabular-nums py-2.5 pr-4 font-mono">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4">
                      {log.actorEmail}{" "}
                      <span style={{ color: "var(--text-muted)" }}>({log.actorRole})</span>
                    </td>
                    <td className="py-2.5 pr-4 font-mono" style={{ color: "var(--accent-primary)" }}>
                      {log.action}
                    </td>
                    <td className="py-2.5 pr-4 font-mono">{log.targetId}</td>
                    <td className="py-2.5">
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                        style={{
                          backgroundColor:
                            log.outcome === "success"
                              ? "var(--accent-success-soft)"
                              : "var(--accent-danger-soft)",
                          color:
                            log.outcome === "success"
                              ? "var(--accent-success)"
                              : "var(--accent-danger)"
                        }}
                      >
                        {log.outcome}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
            No audit events recorded yet. Click Quick Sign In or open the Setup Wizard to begin.
          </p>
        )}
      </section>
    </div>
  );
}

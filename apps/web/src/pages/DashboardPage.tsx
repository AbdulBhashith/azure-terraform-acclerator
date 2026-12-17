import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cloud,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  KeyRound,
  Layers,
  Rocket,
  ShieldAlert
} from "lucide-react";
import { api } from "../api/client";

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

  const cards = [
    {
      label: "Git Organizations",
      value: data?.gitConnections.length ?? 0,
      icon: FolderGit2,
      sub: "Azure DevOps & GitHub (Primary)",
      to: "/onboarding?step=git"
    },
    {
      label: "Azure Subscriptions",
      value: data?.azureConnections.length ?? 0,
      icon: Cloud,
      sub: "Optional for live apply",
      to: "/onboarding?step=azure"
    },
    {
      label: "Enterprise Repositories",
      value: data?.metrics.totalRepositories ?? 0,
      icon: Layers,
      sub: "L0 / L1 / L2 / AI-GW / L3",
      to: "/landing-zones"
    },
    {
      label: "Pending Pull Requests",
      value: data?.metrics.pendingPullRequests ?? 0,
      icon: GitPullRequest,
      sub: "Awaiting review & apply",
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
      label: "Recent Deployments",
      value: data?.metrics.recentDeployments ?? 0,
      icon: Rocket,
      sub: "Saved plan apply runs",
      to: "/deployments"
    }
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Enterprise Platform Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Connect GitHub or Azure DevOps first to initialize repositories, optionally link your
            Azure subscription or AI key, and generate AVM Terraform code safely.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
          <Activity className="h-4 w-4 text-sky-400" />
          <span className="text-slate-300">
            Validated Configurations:{" "}
            <strong className="text-white">{data?.metrics.validatedConfigurations ?? 0}</strong>
          </span>
        </div>
      </header>

      {/* Guided Quick-Start Strip */}
      <section className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-slate-900 via-slate-900/95 to-sky-950/30 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Quick-Start Workflow</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Git is primary for initializing enterprise repositories; Azure Subscription and AI
              API Key are optional until you deploy live or use AI-assisted suggestions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/onboarding?step=git")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
          >
            Open Setup Wizard <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => navigate("/onboarding?step=git")}
            className={`rounded-xl border p-3.5 text-left transition ${
              gitReady
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-amber-500/40 bg-amber-500/10 hover:border-amber-400"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-white">
                <GitBranch className="h-4 w-4 text-amber-300" /> 1. Git Provider
              </span>
              <span className="rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">
                Primary
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-300">
              {gitReady
                ? "Connected — ready to initialize enterprise repos & PRs"
                : "Connect Azure DevOps or GitHub first to initialize repositories"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigate("/onboarding?step=azure")}
            className={`rounded-xl border p-3.5 text-left transition ${
              azureReady
                ? "border-sky-500/40 bg-sky-500/10"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-white">
                <Cloud className="h-4 w-4 text-sky-400" /> 2. Azure Sub
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                Optional
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {azureReady
                ? "Subscription linked for Level 0 bootstrap"
                : "Skip for now or add later for live Azure deployment"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigate("/onboarding?step=ai")}
            className={`rounded-xl border p-3.5 text-left transition ${
              aiReady
                ? "border-purple-500/40 bg-purple-500/10"
                : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-white">
                <KeyRound className="h-4 w-4 text-purple-400" /> 3. AI API Key
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                Optional
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {aiReady
                ? `Configured (${aiQuery.data?.config?.provider})`
                : "Add OpenAI / Azure OpenAI / Gemini / Claude key if needed"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => navigate("/workloads")}
            className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-left transition hover:border-sky-500/50"
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-white">
                <FolderGit2 className="h-4 w-4 text-emerald-400" /> 4. Build Code
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Select AVM resource, merge HCL safely, and raise a Pull Request
            </p>
          </button>
        </div>
      </section>

      {health?.terraform.archWarning && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <div className="font-medium">Host Toolchain Advisory</div>
            <p className="mt-0.5 text-xs text-amber-200/90">{health.terraform.archWarning}</p>
          </div>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.label}
              type="button"
              onClick={() => navigate(c.to)}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-left transition hover:border-sky-500/40 hover:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                  {c.label}
                </span>
                <Icon className="h-4 w-4 text-sky-400" />
              </div>
              <div className="mt-3 text-3xl font-semibold text-white">{c.value}</div>
              <div className="mt-1 text-xs text-slate-500">{c.sub}</div>
            </button>
          );
        })}
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">CAF &amp; AI Landing Zone Hierarchy</h2>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
              Strict State &amp; Repo Isolation
            </span>
          </div>
          <div className="mt-4 space-y-3">
            {CAF_HIERARCHY.map((item) => (
              <div
                key={item.level}
                className="rounded-lg border border-slate-800/90 bg-slate-950/60 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-300">
                      {item.level}
                    </span>
                    <span className="text-sm font-medium text-white">{item.title}</span>
                  </div>
                  <code className="rounded bg-slate-900 px-2 py-0.5 text-xs text-emerald-300">
                    {item.repoPattern}
                  </code>
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{item.purpose}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-6 lg:col-span-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-base font-semibold text-white">Local Control Plane Toolchain</h2>
            {health ? (
              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Node.js Runtime</dt>
                  <dd className="font-mono text-slate-200">{health.nodeVersion}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Terraform CLI</dt>
                  <dd className="font-mono text-slate-200">
                    {health.terraform.available ? health.terraform.version : "Missing"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Go HCL AST Engine</dt>
                  <dd className="font-mono text-emerald-300">
                    {health.hclEngine.built ? "Compiled & Ready" : "Go Ready"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Git CLI</dt>
                  <dd className="font-mono text-slate-200">
                    {health.git.available ? health.git.version : "Missing"}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Azure CLI</dt>
                  <dd className="flex items-center gap-1.5 font-mono text-slate-200">
                    <span>{health.azCli.version ?? "Missing"}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        health.azCli.authenticated
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {health.azCli.authenticated ? "Signed In" : "Optional"}
                    </span>
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="mt-4 text-xs text-slate-500">Inspecting toolchain...</div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
            <h2 className="text-base font-semibold text-white">Approved Environments</h2>
            <div className="mt-3 space-y-2">
              {data?.environments.map((env) => (
                <div
                  key={env.id}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold uppercase text-white">{env.code}</span>
                    <span className="ml-2 text-slate-400">{env.displayName}</span>
                  </div>
                  {env.requiresApproval ? (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">
                      <ShieldAlert className="h-3 w-3" />
                      {env.isLockedApproval ? "Locked Approval" : "Approval Req"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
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

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 className="text-base font-semibold text-white">Recent Platform Audit Trail</h2>
        {data?.recentAuditLogs.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Target</th>
                  <th className="py-2">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.recentAuditLogs.map((log) => (
                  <tr key={log.id} className="text-slate-300">
                    <td className="py-2 pr-4 font-mono text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-4">
                      {log.actorEmail}{" "}
                      <span className="text-slate-500">({log.actorRole})</span>
                    </td>
                    <td className="py-2 pr-4 font-mono text-sky-300">{log.action}</td>
                    <td className="py-2 pr-4 font-mono">{log.targetId}</td>
                    <td className="py-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          log.outcome === "success"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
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
          <p className="mt-3 text-xs text-slate-500">
            No audit events recorded yet. Use Quick Sign In or the Setup Wizard to get started.
          </p>
        )}
      </section>
    </div>
  );
}

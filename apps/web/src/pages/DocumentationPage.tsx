import { BookOpen, CheckCircle2, FolderGit2, GitPullRequest, Layers, ShieldCheck, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";

const SECTIONS = [
  {
    id: "login-setup",
    step: "Step 1 · Login & Provider Setup",
    title: "Sign In, Connect GitHub / Azure DevOps & Optional Subscription",
    icon: Sparkles,
    summary:
      "Authenticate into the console, authorize Azure DevOps or GitHub (or local Gitea for isolated testing), and optionally connect an Azure Subscription.",
    points: [
      "Azure DevOps & GitHub tokens are encrypted at rest with AES-256-GCM and never exposed to browser storage.",
      "Azure Subscription setup is 100% optional during initial configuration—skip it anytime and still configure all L0–L3 repositories.",
      "Once Git is connected, click 'Clone & Initialize All AVM Module Repositories' to mirror all official Microsoft AVM Resources, Patterns, Utilities, and shared CI/CD templates into azure-shared-avm-enterprise-modules."
    ]
  },
  {
    id: "level0",
    step: "Step 2 · Level 0",
    title: "Level 0 – Initial Governance & Remote State Foundation",
    icon: Layers,
    summary:
      "Creates the bedrock repository (azure-level0-bootstrap) holding the .tfvars configuration for the centralized Terraform remote state Storage Account, Key Vault, Log Analytics, and Workload Identity Federation.",
    points: [
      "Must be completed first before Level 1 governance is unlocked.",
      "Stores configuration in environments/global/level0_bootstrap.tfvars referencing azure-shared-avm-enterprise-modules//stacks/level0.",
      "Uses state key level0/bootstrap/terraform.tfstate with Entra Workload Identity Federation."
    ]
  },
  {
    id: "level1",
    step: "Step 3 · Level 1",
    title: "Level 1 – Centralized Governance, Providers & Version Constraints",
    icon: ShieldCheck,
    summary:
      "Creates azure-level1-governance and centralizes ALL Terraform providers, pinned version constraints, Azure Policies (YAML), and RBAC definitions.",
    points: [
      "Centralizes versions.tf (Terraform >= 1.13.0, azurerm = 4.81.0, azapi = 2.13.0, azurerm backend) and providers.tf inside stacks/level1/.",
      "Stores human-readable YAML guardrails in policies/ai_governance_policies.yaml, policies/security_baseline_policies.yaml, and rbac/role_assignments.yaml.",
      "Level 2 and Level 3 inherit these provider and version rules automatically—you never duplicate provider blocks per workload."
    ]
  },
  {
    id: "level2",
    step: "Step 4 · Level 2",
    title: "Level 2 – Regional Selection & Hub-and-Spoke Architecture",
    icon: Layers,
    summary:
      "Unlocked only after Level 0 and Level 1 complete. Select one or more Azure regions (Americas, Asia, Australia) to generate regional Hub & Spoke networking repositories.",
    points: [
      "Generates azure-level2-<region> (plus optional azure-platform-ai-gateway-<region>) with isolated pipelines and state keys.",
      "Only generates repositories for the Azure regions you explicitly check.",
      "Completing Level 2 unlocks Level 3 Workload Configuration."
    ]
  },
  {
    id: "level3",
    step: "Step 5 · Level 3",
    title: "Level 3 – .tfvars-Only Workload Configuration & Full AVM Inputs",
    icon: FolderGit2,
    summary:
      "Select an approved AVM resource (one resource at a time in the UI; backend supports multi-resource PRs), inspect all mandatory & optional Terraform inputs, preview diffs, and confirm your Pull Request.",
    points: [
      "Level 3 repos contain strictly .tfvars files (e.g., environments/dev/virtual_machines.tfvars, storage_account.tfvars) plus pipelines/azure-pipelines.yml—ZERO .tf, provider, or version files.",
      "Mandatory inputs display normally with required validation badges.",
      "ALL optional AVM inputs are displayed pre-populated with official module defaults and visually greyed out until edited.",
      "Clicking Confirm & Push opens an explicit verification dialog before creating a branch and Pull Request."
    ]
  }
];

export function DocumentationPage() {
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: "var(--accent-primary-soft)",
              color: "var(--accent-primary)"
            }}
          >
            <BookOpen className="h-3 w-3" aria-hidden="true" />
            End-to-End Platform Documentation
          </span>
          <h1 className="font-editorial mt-2 text-3xl font-medium tracking-tight text-[var(--text-primary)]">
            How to Provision Governed Azure Infrastructure
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-[var(--text-secondary)]">
            Step-by-step guide designed for both cloud architects and teams new to Terraform,
            Azure Verified Modules (AVM), and Cloud Adoption Framework (CAF) Landing Zones.
          </p>
        </div>

        <Link to="/onboarding" className="btn-primary text-xs">
          Start Setup &amp; AVM Initialization
        </Link>
      </header>

      <section className="grid gap-5">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          return (
            <article key={sec.id} className="surface-card space-y-3 p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: "var(--accent-primary-soft)",
                      color: "var(--accent-primary)"
                    }}
                  >
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                      {sec.step}
                    </div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      {sec.title}
                    </h2>
                  </div>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{sec.summary}</p>

              <ul className="space-y-2 pt-1 text-xs text-[var(--text-secondary)]">
                {sec.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2">
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-success)]"
                      aria-hidden="true"
                    />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </section>

      <section className="surface-card p-6">
        <div className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
          <GitPullRequest className="h-4.5 w-4.5 text-[var(--accent-warm)]" aria-hidden="true" />
          Pull Request Review &amp; Tracking
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          Before any commit or Pull Request is pushed, Terraform Studio displays a confirmation prompt:{" "}
          <strong>&ldquo;Are you sure you want to push these changes and create a Pull Request?&rdquo;</strong>{" "}
          alongside the exact list of modified <code className="font-mono">.tfvars</code> files and
          AST diff validation results. Once confirmed, track all live Pull Requests and trigger
          environment-isolated Azure DevOps pipelines from{" "}
          <Link to="/git" className="font-semibold text-[var(--accent-primary)] underline">
            Git &amp; Pull Requests
          </Link>{" "}
          and{" "}
          <Link to="/deployments" className="font-semibold text-[var(--accent-primary)] underline">
            Pipelines &amp; Deploy
          </Link>
          . Full offline Markdown documentation is also available in{" "}
          <code className="font-mono">docs/USER_GUIDE.md</code>.
        </p>
      </section>
    </div>
  );
}

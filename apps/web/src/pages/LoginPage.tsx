import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Layers, ShieldCheck, Sparkles } from "lucide-react";
import type { UserRole } from "@tfai/shared";
import { api } from "../api/client";
import { useTheme } from "../lib/theme";

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; desc: string }> = [
  {
    value: "admin",
    label: "Platform Administrator",
    desc: "Full access to Git connections, AVM catalog sync, L0–L3 repositories, and production approvals."
  },
  {
    value: "platform_engineer",
    label: "Platform Engineer",
    desc: "Configure Level 0–2 Landing Zones, pipelines, and governance baselines."
  },
  {
    value: "developer",
    label: "Workload Developer",
    desc: "Configure Level 3 workload .tfvars files and submit Pull Requests."
  }
];

export function LoginPage() {
  const qc = useQueryClient();
  const baseId = useId();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [email, setEmail] = useState("platform-admin@enterprise.local");
  const [displayName, setDisplayName] = useState("Platform Admin");
  const [role, setRole] = useState<UserRole>("admin");
  const [touchedEmail, setTouchedEmail] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: () =>
      api.createSession({
        email: email.trim(),
        displayName: displayName.trim() || "Enterprise User",
        role
      }),
    onSuccess: () => {
      sessionStorage.removeItem("tfai_manual_signout");
      void qc.invalidateQueries({ queryKey: ["session"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      void qc.invalidateQueries({ queryKey: ["workflow-state"] });
    },
    onError: (e: Error) => setErrorMsg(e.message)
  });

  const emailInvalid = touchedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouchedEmail(true);
    setErrorMsg(null);
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg("Enter a valid enterprise email address.");
      return;
    }
    loginMutation.mutate();
  };

  return (
    <div
      className="flex min-h-screen flex-col justify-center px-4 py-10 sm:px-6"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      <div className="mx-auto grid w-full max-w-5xl items-stretch gap-6 lg:grid-cols-[1.05fr_1fr]">
        {/* Left: Guided Governance Journey Overview */}
        <section className="surface-card flex flex-col justify-between p-7 sm:p-9">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: "var(--accent-warm-soft)",
                    color: "var(--accent-warm)",
                    border: "1px solid var(--border-subtle)"
                  }}
                >
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="font-display text-sm font-bold tracking-tight">
                    TFAI Platform
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Azure CAF · AVM · AI Landing Zone
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                className="btn-secondary text-xs"
              >
                {resolvedTheme === "dark" ? "Light Mode" : "Dark Mode"}
              </button>
            </div>

            <h1 className="font-editorial mt-7 text-3xl font-medium tracking-tight text-[var(--text-primary)] sm:text-4xl">
              Governed Azure Infrastructure Without Manual HCL Boilerplate.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
              Sign in to walk through the structured Azure Cloud Adoption Framework (CAF) &amp; Azure
              Verified Modules (AVM) workflow—starting with Git setup and progressing sequentially
              through Level 0, Level 1, Level 2, and Level 3.
            </p>

            <ol className="mt-7 space-y-3 text-xs">
              {[
                {
                  step: "1. Connect Git & AVM Catalog",
                  detail:
                    "Link Azure DevOps or GitHub (optional Azure subscription) and mirror official AVM modules."
                },
                {
                  step: "2. Level 0 → Level 1 Governance",
                  detail:
                    "Establish remote state foundations, then centralize Terraform providers, versions & YAML policies."
                },
                {
                  step: "3. Level 2 Hub & Spoke Regions",
                  detail:
                    "Choose target Azure regions (Americas, Asia, Australia) to generate regional Hub & Spoke repos."
                },
                {
                  step: "4. Level 3 .tfvars & Pull Request",
                  detail:
                    "Configure full AVM module inputs (.tfvars-only), preview diffs, and explicitly confirm PR creation."
                }
              ].map((item) => (
                <li key={item.step} className="surface-inset flex items-start gap-3 p-3">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{item.step}</div>
                    <div className="mt-0.5 text-[var(--text-secondary)]">{item.detail}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div
            className="mt-7 flex items-center gap-2 border-t pt-4 text-[11px]"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Centralized Level 1 Governance · .tfvars-Only Level 3 Repositories · Explicit PR Gates
            </span>
          </div>
        </section>

        {/* Right: Sign In Form */}
        <section className="surface-card flex flex-col justify-center p-7 sm:p-9">
          <div className="mb-6">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--accent-primary-soft)",
                color: "var(--accent-primary)"
              }}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Enterprise Console Sign In
            </span>
            <h2 className="mt-3 text-xl font-semibold text-[var(--text-primary)]">
              Access Your Workspace
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Authenticate with your enterprise identity and select your workspace role.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-4 rounded-lg border px-3.5 py-2.5 text-xs"
              style={{
                borderColor: "var(--accent-danger)",
                backgroundColor: "var(--accent-danger-soft)",
                color: "var(--accent-danger)"
              }}
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor={`${baseId}-email`}
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Work Email
              </label>
              <input
                id={`${baseId}-email`}
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-invalid={emailInvalid || undefined}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setTouchedEmail(true)}
                placeholder="name@enterprise.com"
                className="input-material mt-1.5 w-full"
              />
              {emailInvalid && (
                <p className="mt-1 text-[11px]" style={{ color: "var(--accent-danger)" }}>
                  Please enter a valid work email address.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor={`${baseId}-name`}
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Display Name
              </label>
              <input
                id={`${baseId}-name`}
                name="name"
                type="text"
                autoComplete="name"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Platform Architect"
                className="input-material mt-1.5 w-full"
              />
            </div>

            <div>
              <label
                htmlFor={`${baseId}-role`}
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Workspace Role
              </label>
              <select
                id={`${baseId}-role`}
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="input-material mt-1.5 w-full"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                {ROLE_OPTIONS.find((r) => r.value === role)?.desc}
              </p>
            </div>

            <button
              type="submit"
              disabled={loginMutation.isPending}
              className="btn-primary mt-2 w-full py-2.5 text-sm"
            >
              {loginMutation.isPending ? "Signing In..." : "Sign In & Continue to Setup"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

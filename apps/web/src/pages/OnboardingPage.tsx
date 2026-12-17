import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Cloud, KeyRound, Play, ServerCog, ShieldAlert } from "lucide-react";
import { api } from "../api/client";

const ONBOARDING_STEPS = [
  "1. Authenticate Git Provider (GitHub App / ADO Entra OAuth)",
  "2. Select Organization & Project",
  "3. Validate Repository & Pipeline Permissions",
  "4. Initialize Shared AVM Wrappers & Pipeline Templates Repos",
  "5. Validate Azure Subscription & WIF Access",
  "6. Bootstrap Stage 1: Temporary Local State Initialization",
  "7. Bootstrap Stage 2: Provision Storage Account, Key Vault & Log Analytics",
  "8. Bootstrap Stage 3: Migrate State to Remote Backend (level0/bootstrap/terraform.tfstate)",
  "9. Bootstrap Stage 4: Verify Remote State & Shred Local Temporary State",
  "10. Initialize Level 0 & Level 1 Governance Pull Requests"
];

export function OnboardingPage() {
  const qc = useQueryClient();
  const azureQuery = useQuery({ queryKey: ["azure-status"], queryFn: api.getAzureStatus });
  const gitQuery = useQuery({ queryKey: ["git-connections"], queryFn: api.listGitConnections });
  const runsQuery = useQuery({ queryKey: ["bootstrap-runs"], queryFn: api.listBootstrapRuns });

  const [tenantId, setTenantId] = useState("00000000-0000-0000-0000-000000000000");
  const [subscriptionId, setSubscriptionId] = useState("00000000-0000-0000-0000-000000000000");
  const [subscriptionName, setSubscriptionName] = useState("Enterprise-Platform-Sub");
  const [storageAccountName, setStorageAccountName] = useState("sttfstateentl0global01");
  const [location, setLocation] = useState("southeastasia");
  const [gitConnectionId, setGitConnectionId] = useState("");
  const [executeLiveApply, setExecuteLiveApply] = useState(false);
  const [seedRepos, setSeedRepos] = useState(false);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const registerAzMutation = useMutation({
    mutationFn: api.registerAzureConnection,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: res.liveAzureVerified
          ? "Azure subscription verified live via az CLI and registered."
          : "Azure subscription metadata saved (live az CLI session not matched)."
      });
      void qc.invalidateQueries({ queryKey: ["azure-status"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const bootstrapMutation = useMutation({
    mutationFn: api.startBootstrap,
    onSuccess: (res) => {
      setBanner({
        kind: "ok",
        text: `Bootstrap run finished with status '${res.status}'.`
      });
      void qc.invalidateQueries({ queryKey: ["bootstrap-runs"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => setBanner({ kind: "err", text: e.message })
  });

  const az = azureQuery.data;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-white">
          Platform Onboarding &amp; Level 0 Bootstrap
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Two-phase remote Terraform backend bootstrap (Storage Account, Key Vault, Log Analytics,
          Federated WIF Identity) with zero state files or secrets committed to Git.
        </p>
      </div>

      {banner && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            banner.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-5">
          <div className="flex items-center gap-2">
            <ServerCog className="h-5 w-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Guided Bootstrap Checklist</h2>
          </div>
          <ol className="mt-4 space-y-2 text-xs text-slate-300">
            {ONBOARDING_STEPS.map((s) => (
              <li key={s} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                {s}
              </li>
            ))}
          </ol>
        </section>

        <div className="space-y-6 lg:col-span-7">
          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="h-5 w-5 text-sky-400" />
                <h2 className="text-base font-semibold text-white">Azure Subscription Access</h2>
              </div>
              {az?.authenticated ? (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> az CLI Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" /> az login required for live apply
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-slate-400">Tenant ID</label>
                <input
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Subscription ID</label>
                <input
                  value={subscriptionId}
                  onChange={(e) => setSubscriptionId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Subscription Name</label>
                <input
                  value={subscriptionName}
                  onChange={(e) => setSubscriptionName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                registerAzMutation.mutate({
                  tenantId,
                  subscriptionId,
                  subscriptionName,
                  authMode: "wif_oidc",
                  backendStorageAccount: storageAccountName,
                  backendResourceGroup: `rg-level0-bootstrap-${location}`
                })
              }
              className="rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              Validate &amp; Register Subscription
            </button>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-emerald-400" />
              <h2 className="text-base font-semibold text-white">
                Execute Two-Phase Level 0 Bootstrap
              </h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-slate-400">Backend Storage Account</label>
                <input
                  value={storageAccountName}
                  onChange={(e) => setStorageAccountName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Primary Region</label>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Git Connection (Optional)</label>
                <select
                  value={gitConnectionId}
                  onChange={(e) => setGitConnectionId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="">None (Bootstrap Only)</option>
                  {(gitQuery.data?.connections ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.provider}: {c.organization}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-300">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={executeLiveApply}
                  onChange={(e) => setExecuteLiveApply(e.target.checked)}
                />
                Execute Live Azure Apply + State Migration (requires authenticated az login)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={seedRepos}
                  onChange={(e) => setSeedRepos(e.target.checked)}
                />
                Seed Foundation Repos via Pull Requests
              </label>
            </div>

            <button
              type="button"
              disabled={bootstrapMutation.isPending}
              onClick={() =>
                bootstrapMutation.mutate({
                  subscriptionId,
                  tenantId,
                  location,
                  storageAccountName,
                  resourceGroupName: `rg-level0-bootstrap-${location}`,
                  gitConnectionId: gitConnectionId || undefined,
                  executeLiveAzureApply: executeLiveApply,
                  seedEnterpriseRepositories: seedRepos
                })
              }
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {bootstrapMutation.isPending ? "Running Bootstrap..." : "Start Level 0 Bootstrap"}
            </button>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="text-xs font-semibold text-slate-300">Recent Bootstrap Runs</div>
              {(runsQuery.data?.runs ?? []).map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                >
                  <div className="flex justify-between">
                    <span className="font-mono text-sky-300">{r.stage}</span>
                    <span className="uppercase text-emerald-300">{r.status}</span>
                  </div>
                  <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-400">
                    {r.logs.map((l, idx) => (
                      <div key={idx}>
                        [{l.stage}] {l.message}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

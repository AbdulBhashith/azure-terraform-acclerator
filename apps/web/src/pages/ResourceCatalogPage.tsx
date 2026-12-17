import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Blocks, Bot, Lock, Search, ShieldCheck } from "lucide-react";
import type { AvmModuleCatalogEntry } from "@tfai/shared";
import { api } from "../api/client";

const CATEGORIES = [
  "All",
  "Compute",
  "Networking",
  "Security",
  "Storage",
  "Monitoring",
  "AI & ML",
  "Databases"
];

export function ResourceCatalogPage() {
  const navigate = useNavigate();
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState<string>("aks");

  const modulesQuery = useQuery({
    queryKey: ["catalog-modules", category, search],
    queryFn: () => api.listCatalogModules({ category, search })
  });

  const modules = modulesQuery.data?.modules ?? [];
  const selected: AvmModuleCatalogEntry | undefined =
    modules.find((m) => m.catalogKey === selectedKey) ?? modules[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Azure Verified Modules (AVM) Catalog</h1>
          <p className="mt-1 text-sm text-slate-400">
            Official pinned Microsoft AVM modules wrapped with enterprise naming, tags, private
            networking, and diagnostic guardrails.
          </p>
        </div>
        <div className="relative w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search AKS, VNet, Foundry, Search..."
            className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-xs text-white focus:border-sky-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              category === cat
                ? "bg-sky-600 text-white"
                : "border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-5">
          {modules.map((mod) => (
            <button
              key={mod.catalogKey}
              type="button"
              onClick={() => setSelectedKey(mod.catalogKey)}
              className={`w-full rounded-xl border p-4 text-left transition ${
                selected?.catalogKey === mod.catalogKey
                  ? "border-sky-500/60 bg-sky-500/10"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {mod.isAiLzReference ? (
                    <Bot className="h-4 w-4 shrink-0 text-purple-400" />
                  ) : (
                    <Blocks className="h-4 w-4 shrink-0 text-sky-400" />
                  )}
                  <span className="text-sm font-semibold text-white">{mod.resourceName}</span>
                </div>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                  v{mod.pinnedVersion}
                </span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">{mod.description}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded bg-slate-950 px-2 py-0.5 text-slate-300">{mod.category}</span>
                <span className="truncate font-mono text-slate-500">{mod.avmSource}</span>
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-white">{selected.resourceName}</h2>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs text-emerald-300">
                    Pinned {selected.pinnedVersion}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{selected.description}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/workloads?resource=${selected.catalogKey}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-500"
              >
                Generate Terraform <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-slate-500">Official AVM Source</div>
                <div className="mt-1 font-mono text-sky-300 break-all">{selected.avmSource}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                <div className="text-slate-500">Enterprise Wrapper Module</div>
                <div className="mt-1 font-mono text-emerald-300 break-all">
                  {selected.enterpriseWrapperPath}
                </div>
              </div>
            </div>

            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <ShieldCheck className="h-4 w-4 text-emerald-400" /> Enforced Security &amp; Governance
              </h3>
              <ul className="mt-2 space-y-1 text-xs text-slate-300">
                {selected.securityControls.map((ctrl) => (
                  <li key={ctrl} className="flex items-center gap-2">
                    <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                    <span>{ctrl}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Configurable Schema Inputs ({selected.inputsSchema.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-1.5 pr-3">Property</th>
                      <th className="py-1.5 pr-3">Type</th>
                      <th className="py-1.5 pr-3">Req</th>
                      <th className="py-1.5">Default</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {selected.inputsSchema.map((f) => (
                      <tr key={f.name}>
                        <td className="py-1.5 pr-3 font-mono text-sky-300">{f.name}</td>
                        <td className="py-1.5 pr-3 text-slate-400">{f.type}</td>
                        <td className="py-1.5 pr-3">
                          {f.required ? (
                            <span className="text-amber-300">Required</span>
                          ) : (
                            <span className="text-slate-500">Optional</span>
                          )}
                        </td>
                        <td className="py-1.5 font-mono text-slate-300">
                          {JSON.stringify(f.defaultValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Module Outputs
                </h3>
                <ul className="mt-2 space-y-1 font-mono text-xs text-slate-400">
                  {selected.outputs.map((o) => (
                    <li key={o.name}>
                      <span className="text-purple-300">{o.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Dependencies
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selected.dependencies.length > 0 ? (
                    selected.dependencies.map((d) => (
                      <span
                        key={d}
                        className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300"
                      >
                        {d}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">Standalone root resource</span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Terraform HCL Reference
              </h3>
              <pre className="mt-2 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200">
                <code>{selected.exampleHcl}</code>
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

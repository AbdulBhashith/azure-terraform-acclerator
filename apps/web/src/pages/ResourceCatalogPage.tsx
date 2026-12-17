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
          <h1 className="font-editorial text-3xl font-medium tracking-tight" style={{ color: "var(--text-primary)" }}>
            Azure Verified Modules (AVM) Catalog
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Official pinned Microsoft AVM modules wrapped with enterprise naming, tags, private
            networking, and diagnostic guardrails.
          </p>
        </div>
        <div className="relative w-72">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4"
            style={{ color: "var(--text-muted)" }}
          />
          <input
            aria-label="Search AVM catalog"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search AKS, VNet, Foundry, Search..."
            className="input-material w-full pl-9"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Resource categories">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            onClick={() => setCategory(cat)}
            className="rounded-lg px-3 py-1.5 text-xs font-medium transition"
            style={
              category === cat
                ? {
                    backgroundColor: "var(--bg-surface)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-strong)",
                    boxShadow: "var(--shadow-card)"
                  }
                : { color: "var(--text-secondary)" }
            }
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
              className="surface-card w-full p-4 text-left transition"
              style={
                selected?.catalogKey === mod.catalogKey
                  ? { borderColor: "var(--accent-primary)" }
                  : undefined
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {mod.isAiLzReference ? (
                    <Bot className="h-4 w-4 shrink-0" style={{ color: "var(--accent-purple)" }} />
                  ) : (
                    <Blocks className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} />
                  )}
                  <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                    {mod.resourceName}
                  </span>
                </div>
                <span
                  className="rounded px-2 py-0.5 font-mono text-[11px] font-medium"
                  style={{
                    backgroundColor: "var(--accent-success-soft)",
                    color: "var(--accent-success)"
                  }}
                >
                  v{mod.pinnedVersion}
                </span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                {mod.description}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className="rounded px-2 py-0.5"
                  style={{ backgroundColor: "var(--bg-surface-subtle)", color: "var(--text-secondary)" }}
                >
                  {mod.category}
                </span>
                <span className="truncate font-mono" style={{ color: "var(--text-muted)" }}>
                  {mod.avmSource}
                </span>
              </div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="surface-card space-y-5 p-6 lg:col-span-7">
            <div
              className="flex flex-wrap items-start justify-between gap-3 border-b pb-4"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                    {selected.resourceName}
                  </h2>
                  <span
                    className="rounded px-2 py-0.5 font-mono text-xs"
                    style={{
                      backgroundColor: "var(--accent-success-soft)",
                      color: "var(--accent-success)"
                    }}
                  >
                    Pinned {selected.pinnedVersion}
                  </span>
                </div>
                <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {selected.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/workloads?resource=${selected.catalogKey}`)}
                className="btn-primary"
              >
                Open in Studio <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="surface-inset p-3">
                <div style={{ color: "var(--text-muted)" }}>Official AVM Source</div>
                <div className="mt-1 break-all font-mono" style={{ color: "var(--accent-primary)" }}>
                  {selected.avmSource}
                </div>
              </div>
              <div className="surface-inset p-3">
                <div style={{ color: "var(--text-muted)" }}>Enterprise Wrapper Module</div>
                <div className="mt-1 break-all font-mono" style={{ color: "var(--accent-success)" }}>
                  {selected.enterpriseWrapperPath}
                </div>
              </div>
            </div>

            <div>
              <h3
                className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent-success)" }} /> Enforced
                Security &amp; Governance
              </h3>
              <ul className="mt-2 space-y-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                {selected.securityControls.map((ctrl) => (
                  <li key={ctrl} className="flex items-center gap-2">
                    <Lock className="h-3 w-3 shrink-0" style={{ color: "var(--accent-warning)" }} />
                    <span>{ctrl}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Configurable Schema Inputs ({selected.inputsSchema.length})
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">AVM module input schema</caption>
                  <thead
                    className="border-b"
                    style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                  >
                    <tr>
                      <th scope="col" className="py-1.5 pr-3 font-medium">Property</th>
                      <th scope="col" className="py-1.5 pr-3 font-medium">Type</th>
                      <th scope="col" className="py-1.5 pr-3 font-medium">Req</th>
                      <th scope="col" className="py-1.5 font-medium">Default</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                    {selected.inputsSchema.map((f) => (
                      <tr key={f.name}>
                        <td className="py-1.5 pr-3 font-mono" style={{ color: "var(--accent-primary)" }}>
                          {f.name}
                        </td>
                        <td className="py-1.5 pr-3" style={{ color: "var(--text-secondary)" }}>
                          {f.type}
                        </td>
                        <td className="py-1.5 pr-3">
                          <span
                            style={{
                              color: f.required ? "var(--accent-warning)" : "var(--text-muted)"
                            }}
                          >
                            {f.required ? "Required" : "Optional"}
                          </span>
                        </td>
                        <td className="py-1.5 font-mono" style={{ color: "var(--text-primary)" }}>
                          {JSON.stringify(f.defaultValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3
                className="text-xs font-semibold uppercase tracking-wider"
                style={{ color: "var(--text-muted)" }}
              >
                Terraform HCL Reference
              </h3>
              <pre className="code-block mt-2 overflow-x-auto p-3.5 text-xs">
                <code>{selected.exampleHcl}</code>
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

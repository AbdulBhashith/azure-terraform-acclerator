import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Blocks, Bot, Compass, GitBranch, Rocket, Search, Sparkles, X } from "lucide-react";
import { api } from "../api/client";

interface CommandItem {
  id: string;
  label: string;
  category: string;
  hint: string;
  to: string;
  kind: "page" | "module" | "action";
}

const STATIC_COMMANDS: CommandItem[] = [
  { id: "nav-home", label: "Overview Dashboard", category: "Pages", hint: "Platform health & quick actions", to: "/", kind: "page" },
  { id: "nav-setup", label: "Setup Wizard — Connect GitHub / Azure DevOps", category: "Primary Setup", hint: "Step 1: Connect Git first", to: "/onboarding?step=git", kind: "action" },
  { id: "nav-azure", label: "Azure Subscription & Level 0 Backend (Optional)", category: "Setup", hint: "Optional live Azure apply", to: "/onboarding?step=azure", kind: "action" },
  { id: "nav-ai-key", label: "Add Optional AI Provider API Key", category: "Setup", hint: "OpenAI / Azure OpenAI / Gemini / Claude", to: "/onboarding?step=ai", kind: "action" },
  { id: "nav-studio", label: "Terraform Studio (Generate & Merge HCL)", category: "Build", hint: "Dynamic forms & Monaco AST diff", to: "/workloads", kind: "page" },
  { id: "nav-catalog", label: "AVM Module Catalog", category: "Build", hint: "Browse 16+ pinned official modules", to: "/catalog", kind: "page" },
  { id: "nav-ailz", label: "AI Landing Zone & Regional Gateways", category: "AI Platform", hint: "APIM Gateway, Agent LZ, Traditional AI", to: "/ai-landing-zone", kind: "page" },
  { id: "nav-lz", label: "Landing Zone Hierarchy (L0–L3)", category: "Architecture", hint: "Initialize enterprise CAF repos", to: "/landing-zones", kind: "page" },
  { id: "nav-git", label: "Git & Pull Requests", category: "Delivery", hint: "Branches, commits & PR tracking", to: "/git", kind: "page" },
  { id: "nav-deploy", label: "Pipelines & Deployments", category: "Delivery", hint: "Trigger PL-* ADO YAML pipelines", to: "/deployments", kind: "page" },
  { id: "nav-settings", label: "Environments, Naming & RBAC", category: "Governance", hint: "DEV / UAT / PRD gates & theme", to: "/settings", kind: "page" }
];

export function CommandPalette({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");

  const modulesQuery = useQuery({
    queryKey: ["catalog-modules", "All", ""],
    queryFn: () => api.listCatalogModules()
  });

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQuery("");
      dlg.showModal();
      setTimeout(() => inputRef.current?.focus(), 10);
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Fallback for browsers without closedby="any"
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const outside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dlg.close();
    };
    dlg.addEventListener("pointerdown", onDown);
    dlg.addEventListener("pointerup", onUp);
    return () => {
      dlg.removeEventListener("pointerdown", onDown);
      dlg.removeEventListener("pointerup", onUp);
    };
  }, []);

  const items = useMemo<CommandItem[]>(() => {
    const modItems: CommandItem[] = (modulesQuery.data?.modules ?? []).map((m) => ({
      id: `mod-${m.catalogKey}`,
      label: `Deploy ${m.resourceName}`,
      category: `AVM · ${m.category}`,
      hint: `${m.avmSource} v${m.pinnedVersion}`,
      to: `/workloads?resource=${m.catalogKey}`,
      kind: "module"
    }));
    const all = [...STATIC_COMMANDS, ...modItems];
    if (!query.trim()) return all.slice(0, 12);
    const q = query.trim().toLowerCase();
    return all
      .filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          i.category.toLowerCase().includes(q) ||
          i.hint.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [modulesQuery.data?.modules, query]);

  const jump = (to: string) => {
    dialogRef.current?.close();
    onClose();
    navigate(to);
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="cmd-palette-title"
      onClose={onClose}
      className="m-auto w-full max-w-2xl rounded-2xl p-0"
    >
      <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--border-subtle)" }}>
        <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
        <h1 id="cmd-palette-title" className="sr-only">
          Quick Navigation Command Palette
        </h1>
        <input
          ref={inputRef}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Azure AVM resources, Landing Zones, or actions..."
          className="w-full bg-transparent text-sm focus:outline-none"
          style={{ color: "var(--text-primary)" }}
        />
        <button
          type="button"
          aria-label="Close command palette"
          onClick={() => {
            dialogRef.current?.close();
            onClose();
          }}
          className="rounded-md p-1 hover:opacity-80"
          style={{ color: "var(--text-muted)" }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-96 overflow-y-auto p-2">
        {items.length === 0 ? (
          <div className="p-6 text-center text-xs" style={{ color: "var(--text-muted)" }}>
            No matching resources or pages.
          </div>
        ) : (
          <div className="space-y-0.5">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => jump(item.to)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition hover:bg-black/5 dark:hover:bg-white/5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.kind === "module" ? (
                    <Blocks className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} />
                  ) : item.kind === "action" ? (
                    <Sparkles className="h-4 w-4 shrink-0" style={{ color: "var(--accent-warm)" }} />
                  ) : item.to.includes("ai-landing") ? (
                    <Bot className="h-4 w-4 shrink-0" style={{ color: "var(--accent-purple)" }} />
                  ) : item.to.includes("git") ? (
                    <GitBranch className="h-4 w-4 shrink-0" style={{ color: "var(--accent-success)" }} />
                  ) : item.to.includes("deployments") ? (
                    <Rocket className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} />
                  ) : (
                    <Compass className="h-4 w-4 shrink-0" style={{ color: "var(--text-secondary)" }} />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                      {item.label}
                    </div>
                    <div className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                      {item.hint}
                    </div>
                  </div>
                </div>
                <div className="ml-3 flex shrink-0 items-center gap-2">
                  <span
                    className="rounded px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: "var(--bg-surface-subtle)",
                      color: "var(--text-secondary)"
                    }}
                  >
                    {item.category}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className="flex items-center justify-between border-t px-4 py-2 text-[11px]"
        style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
      >
        <span>Tip: Jump directly to any Azure Verified Module or setup step</span>
        <span className="font-mono">Esc to close</span>
      </div>
    </dialog>
  );
}

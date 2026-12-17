import { useState } from "react";
import Editor, { DiffEditor } from "@monaco-editor/react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  FileCode2,
  Rows2,
  ShieldAlert
} from "lucide-react";
import type { TerraformGenerationPreview } from "@tfai/shared";
import { useTheme } from "../lib/theme";

interface HclDiffPreviewProps {
  preview: TerraformGenerationPreview;
  approvedConflicts: string[];
  onToggleConflictApproval: (key: string) => void;
  onReapplyApproved: () => void;
}

type EditorViewMode = "side_by_side" | "inline" | "final";

export function HclDiffPreview({
  preview,
  approvedConflicts,
  onToggleConflictApproval,
  onReapplyApproved
}: HclDiffPreviewProps) {
  const { resolvedTheme } = useTheme();
  const files = Object.keys(preview.mergeResult.mergedFiles).sort();
  const [selectedFile, setSelectedFile] = useState<string>(
    preview.mergeResult.fileSummaries[0]?.file ?? files[0] ?? "environments/dev/storage_account.tfvars"
  );
  const [scopeTab, setScopeTab] = useState<"repo_changes" | "shared_module">("repo_changes");
  const [viewMode, setViewMode] = useState<EditorViewMode>("inline");
  const [copied, setCopied] = useState(false);

  const refFiles = Object.keys(preview.referencedModuleFiles ?? {}).sort();
  const showRefTab = scopeTab === "shared_module" && refFiles.length > 0;
  const activeFile = showRefTab
    ? refFiles[0]
    : files.includes(selectedFile)
      ? selectedFile
      : files[0];
  const originalContent = showRefTab ? "" : (preview.existingFiles[activeFile] ?? "");
  const mergedContent = showRefTab
    ? (preview.referencedModuleFiles?.[activeFile] ?? "")
    : (preview.mergeResult.mergedFiles[activeFile] ?? "");
  const summaryMap = new Map(preview.mergeResult.fileSummaries.map((s) => [s.file, s.action]));
  const monacoTheme = resolvedTheme === "dark" ? "vs-dark" : "vs";
  const monacoLanguage = activeFile?.endsWith(".md")
    ? "markdown"
    : activeFile?.endsWith(".yml") || activeFile?.endsWith(".yaml")
      ? "yaml"
      : "hcl";

  async function copyActiveFile() {
    await navigator.clipboard.writeText(mergedContent);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="space-y-4">
      {/* Compact Validation & Naming KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-inset p-3 text-xs">
          <div className="text-[var(--text-muted)]">AST Merge Status</div>
          <div className="mt-1 font-semibold uppercase text-[var(--accent-primary)]">
            {preview.mergeResult.status}
          </div>
        </div>
        <div className="surface-inset p-3 text-xs">
          <div className="text-[var(--text-muted)]">Terraform fmt</div>
          <div
            className="mt-1 font-semibold"
            style={{
              color: preview.validation.terraformFmtOk
                ? "var(--accent-success)"
                : "var(--accent-danger)"
            }}
          >
            {preview.validation.terraformFmtOk ? "Passed" : "Failed"}
          </div>
        </div>
        <div className="surface-inset p-3 text-xs">
          <div className="text-[var(--text-muted)]">Secret Scan</div>
          <div
            className="mt-1 font-semibold"
            style={{
              color: preview.validation.secretScanPassed
                ? "var(--accent-success)"
                : "var(--accent-danger)"
            }}
          >
            {preview.validation.secretScanPassed ? "Clean" : "Blocked"}
          </div>
        </div>
        <div className="surface-inset p-3 text-xs">
          <div className="text-[var(--text-muted)]">Immutable State Key</div>
          <div
            className="mt-1 truncate font-mono font-medium text-[var(--accent-purple)]"
            title={preview.stateKey}
          >
            {preview.stateKey}
          </div>
        </div>
      </div>

      {/* Explicit Merge Conflict Review Banner */}
      {preview.mergeResult.conflicts.length > 0 && (
        <div
          className="surface-card p-4 text-xs"
          style={{
            borderColor: "var(--accent-warning)",
            backgroundColor: "var(--accent-warning-soft)"
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <AlertTriangle className="h-4 w-4 text-[var(--accent-warning)]" />
              HCL Merge Conflicts Detected — Explicit Approval Required
            </div>
            <button
              type="button"
              disabled={approvedConflicts.length === 0}
              onClick={onReapplyApproved}
              className="btn-primary text-xs"
            >
              Apply Selected Updates ({approvedConflicts.length})
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {preview.mergeResult.conflicts.map((c) => (
              <label key={`${c.file}:${c.key}`} className="surface-card block p-3">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={approvedConflicts.includes(c.key)}
                    onChange={() => onToggleConflictApproval(c.key)}
                  />
                  <span className="font-mono font-semibold text-[var(--accent-warning)]">
                    {c.file} → {c.key}
                  </span>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <pre className="code-block overflow-x-auto p-2 text-[11px]">
                    <code>{c.existingHcl}</code>
                  </pre>
                  <pre className="code-block overflow-x-auto p-2 text-[11px]">
                    <code>{c.proposedHcl}</code>
                  </pre>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Scope Switcher: Target .tfvars Repo vs Referenced Shared Module .tf */}
      {refFiles.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2 text-xs">
          <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setScopeTab("repo_changes")}
              className={`rounded px-2.5 py-1 font-medium transition ${
                scopeTab === "repo_changes"
                  ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Target Repo Changes (.tfvars + Pipeline)
            </button>
            <button
              type="button"
              onClick={() => setScopeTab("shared_module")}
              className={`rounded px-2.5 py-1 font-medium transition ${
                scopeTab === "shared_module"
                  ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Referenced Module (.tf in Shared AVM Repo)
            </button>
          </div>
          {preview.referencedModuleSource && (
            <code className="truncate font-mono text-[11px] text-[var(--text-muted)]">
              {preview.referencedModuleSource}
            </code>
          )}
        </div>
      )}

      {/* Full-Width IDE Code & Diff Surface */}
      <div className="surface-card overflow-hidden">
        {/* Horizontal File Tabs */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"
          style={{
            backgroundColor: "var(--bg-surface-subtle)",
            borderColor: "var(--border-subtle)"
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Generated files">
            {(showRefTab ? refFiles : files).map((f) => {
              const action = showRefTab ? "referenced" : (summaryMap.get(f) ?? "unchanged");
              const isSelected = activeFile === f;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (!showRefTab) setSelectedFile(f);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-xs transition ${
                    isSelected
                      ? "border-[var(--accent-primary)] bg-[var(--bg-surface)] font-semibold text-[var(--accent-primary)] shadow-xs"
                      : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{f}</span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase"
                    style={{
                      backgroundColor:
                        action === "created"
                          ? "var(--accent-success-soft)"
                          : action === "updated" || action === "referenced"
                            ? "var(--accent-primary-soft)"
                            : action === "conflict"
                              ? "var(--accent-warning-soft)"
                              : "var(--bg-surface-subtle)",
                      color:
                        action === "created"
                          ? "var(--accent-success)"
                          : action === "updated" || action === "referenced"
                            ? "var(--accent-primary)"
                            : action === "conflict"
                              ? "var(--accent-warning)"
                              : "var(--text-muted)"
                    }}
                  >
                    {action}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewMode("inline")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
                  viewMode === "inline"
                    ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Rows2 className="h-3 w-3" /> Inline Diff
              </button>
              <button
                type="button"
                onClick={() => setViewMode("side_by_side")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
                  viewMode === "side_by_side"
                    ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Columns2 className="h-3 w-3" /> Split Diff
              </button>
              <button
                type="button"
                onClick={() => setViewMode("final")}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
                  viewMode === "final"
                    ? "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <FileCode2 className="h-3 w-3" /> Final HCL
              </button>
            </div>

            <button
              type="button"
              onClick={() => void copyActiveFile()}
              className="btn-secondary !min-h-[1.85rem] !px-2.5 !py-1 !text-xs"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--accent-success)]" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </>
              )}
            </button>
          </div>
        </div>

        {/* Full-Width Monaco Container (560px tall) */}
        <div>
          {viewMode === "final" ? (
            <Editor
              height="560px"
              theme={monacoTheme}
              language={monacoLanguage}
              value={mergedContent}
              options={{
                readOnly: true,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                fontSize: 13,
                wordWrap: "on",
                padding: { top: 12, bottom: 12 }
              }}
            />
          ) : (
            <DiffEditor
              height="560px"
              theme={monacoTheme}
              language={monacoLanguage}
              original={originalContent}
              modified={mergedContent}
              options={{
                readOnly: true,
                minimap: { enabled: false },
                renderSideBySide: viewMode === "side_by_side",
                scrollBeyondLastLine: false,
                fontSize: 13,
                wordWrap: "on"
              }}
            />
          )}
        </div>
      </div>

      {/* Policy Guardrails Strip */}
      <div className="surface-inset p-3.5">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Governance &amp; Security Policy Checks
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {preview.validation.policyChecks.map((p) => (
            <div key={p.rule} className="flex items-start gap-1.5 text-xs">
              {p.passed ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-success)]" />
              ) : (
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-danger)]" />
              )}
              <span
                className={
                  p.passed ? "text-[var(--text-secondary)]" : "font-medium text-[var(--accent-danger)]"
                }
              >
                {p.message}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

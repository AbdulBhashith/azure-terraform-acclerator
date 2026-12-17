import { useState } from "react";
import { DiffEditor } from "@monaco-editor/react";
import { AlertTriangle, CheckCircle2, FileCode2, ShieldAlert } from "lucide-react";
import type { TerraformGenerationPreview } from "@tfai/shared";
import { useTheme } from "../lib/theme";

interface HclDiffPreviewProps {
  preview: TerraformGenerationPreview;
  approvedConflicts: string[];
  onToggleConflictApproval: (key: string) => void;
  onReapplyApproved: () => void;
}

export function HclDiffPreview({
  preview,
  approvedConflicts,
  onToggleConflictApproval,
  onReapplyApproved
}: HclDiffPreviewProps) {
  const { resolvedTheme } = useTheme();
  const files = Object.keys(preview.mergeResult.mergedFiles).sort();
  const [selectedFile, setSelectedFile] = useState<string>(
    preview.mergeResult.fileSummaries[0]?.file ?? files[0] ?? "terraform/main.tf"
  );

  const activeFile = files.includes(selectedFile) ? selectedFile : files[0];
  const originalContent = preview.existingFiles[activeFile] ?? "";
  const mergedContent = preview.mergeResult.mergedFiles[activeFile] ?? "";
  const summaryMap = new Map(preview.mergeResult.fileSummaries.map((s) => [s.file, s.action]));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="surface-inset p-3 text-xs">
          <div style={{ color: "var(--text-muted)" }}>AST Merge Status</div>
          <div className="mt-1 font-semibold uppercase" style={{ color: "var(--accent-primary)" }}>
            {preview.mergeResult.status}
          </div>
        </div>
        <div className="surface-inset p-3 text-xs">
          <div style={{ color: "var(--text-muted)" }}>Terraform fmt</div>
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
          <div style={{ color: "var(--text-muted)" }}>Secret Scan</div>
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
          <div style={{ color: "var(--text-muted)" }}>Immutable State Key</div>
          <div
            className="mt-1 truncate font-mono font-medium"
            style={{ color: "var(--accent-purple)" }}
            title={preview.stateKey}
          >
            {preview.stateKey}
          </div>
        </div>
      </div>

      {preview.mergeResult.conflicts.length > 0 && (
        <div
          className="surface-card p-4 text-xs"
          style={{
            borderColor: "var(--accent-warning)",
            backgroundColor: "var(--accent-warning-soft)"
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold" style={{ color: "var(--text-primary)" }}>
              <AlertTriangle className="h-4 w-4" style={{ color: "var(--accent-warning)" }} />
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
              <label
                key={`${c.file}:${c.key}`}
                className="surface-card block p-3"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={approvedConflicts.includes(c.key)}
                    onChange={() => onToggleConflictApproval(c.key)}
                  />
                  <span className="font-mono font-semibold" style={{ color: "var(--accent-warning)" }}>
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

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="surface-inset p-3 lg:col-span-4">
          <div className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
            Generated &amp; Merged Files
          </div>
          <div className="mt-2 space-y-1">
            {files.map((f) => {
              const action = summaryMap.get(f) ?? "unchanged";
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setSelectedFile(f)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left font-mono text-xs transition"
                  style={
                    activeFile === f
                      ? {
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--accent-primary)",
                          boxShadow: "var(--shadow-card)"
                        }
                      : { color: "var(--text-secondary)" }
                  }
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f}</span>
                  </span>
                  <span
                    className="ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase"
                    style={{ backgroundColor: "var(--bg-surface)", color: "var(--text-muted)" }}
                  >
                    {action}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 space-y-1.5 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
            {preview.validation.policyChecks.map((p) => (
              <div key={p.rule} className="flex items-start gap-1.5 text-[11px]">
                {p.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-success)" }} />
                ) : (
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-danger)" }} />
                )}
                <span style={{ color: p.passed ? "var(--text-secondary)" : "var(--accent-danger)" }}>
                  {p.message}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="surface-card overflow-hidden lg:col-span-8">
          <div
            className="flex items-center justify-between border-b px-3.5 py-2 text-xs"
            style={{
              backgroundColor: "var(--bg-surface-subtle)",
              borderColor: "var(--border-subtle)"
            }}
          >
            <span className="font-mono font-medium" style={{ color: "var(--text-primary)" }}>
              {activeFile}
            </span>
            <span style={{ color: "var(--text-muted)" }}>Original (Left) vs AST-Merged (Right)</span>
          </div>
          <DiffEditor
            height="430px"
            theme={resolvedTheme === "dark" ? "vs-dark" : "vs"}
            language={activeFile.endsWith(".md") ? "markdown" : "hcl"}
            original={originalContent}
            modified={mergedContent}
            options={{
              readOnly: true,
              minimap: { enabled: false },
              renderSideBySide: true,
              fontSize: 12
            }}
          />
        </div>
      </div>
    </div>
  );
}

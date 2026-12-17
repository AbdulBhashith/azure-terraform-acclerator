import { useState } from "react";
import { DiffEditor } from "@monaco-editor/react";
import { AlertTriangle, CheckCircle2, FileCode2, ShieldAlert } from "lucide-react";
import type { TerraformGenerationPreview } from "@tfai/shared";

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
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
          <div className="text-slate-500">AST Merge Status</div>
          <div className="mt-1 font-semibold uppercase text-sky-300">
            {preview.mergeResult.status}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
          <div className="text-slate-500">Terraform fmt</div>
          <div
            className={`mt-1 font-semibold ${
              preview.validation.terraformFmtOk ? "text-emerald-300" : "text-rose-300"
            }`}
          >
            {preview.validation.terraformFmtOk ? "Passed" : "Failed"}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
          <div className="text-slate-500">Secret Scan</div>
          <div
            className={`mt-1 font-semibold ${
              preview.validation.secretScanPassed ? "text-emerald-300" : "text-rose-300"
            }`}
          >
            {preview.validation.secretScanPassed ? "Clean" : "Blocked"}
          </div>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
          <div className="text-slate-500">Immutable State Key</div>
          <div className="mt-1 truncate font-mono text-purple-300" title={preview.stateKey}>
            {preview.stateKey}
          </div>
        </div>
      </div>

      {preview.mergeResult.conflicts.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              HCL Merge Conflicts Detected — Explicit Approval Required
            </div>
            <button
              type="button"
              disabled={approvedConflicts.length === 0}
              onClick={onReapplyApproved}
              className="rounded bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-500 disabled:opacity-40"
            >
              Apply Selected Updates ({approvedConflicts.length})
            </button>
          </div>
          <div className="mt-3 space-y-2">
            {preview.mergeResult.conflicts.map((c) => (
              <label
                key={`${c.file}:${c.key}`}
                className="block rounded-lg border border-amber-500/30 bg-slate-950/80 p-3"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={approvedConflicts.includes(c.key)}
                    onChange={() => onToggleConflictApproval(c.key)}
                  />
                  <span className="font-mono font-semibold text-amber-300">
                    {c.file} → {c.key}
                  </span>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-[11px] text-slate-300">
                    <code>{c.existingHcl}</code>
                  </pre>
                  <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-[11px] text-emerald-300">
                    <code>{c.proposedHcl}</code>
                  </pre>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 lg:col-span-4">
          <div className="text-xs font-semibold text-slate-300">Generated &amp; Merged Files</div>
          <div className="mt-2 space-y-1">
            {files.map((f) => {
              const action = summaryMap.get(f) ?? "unchanged";
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setSelectedFile(f)}
                  className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left font-mono text-xs ${
                    activeFile === f
                      ? "bg-sky-500/20 text-sky-300"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{f}</span>
                  </span>
                  <span className="ml-2 shrink-0 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                    {action}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 border-t border-slate-800 pt-3 space-y-1.5">
            {preview.validation.policyChecks.map((p) => (
              <div key={p.rule} className="flex items-start gap-1.5 text-[11px]">
                {p.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                <span className={p.passed ? "text-slate-300" : "text-rose-300"}>{p.message}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-800 lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-2 text-xs">
            <span className="font-mono text-slate-300">{activeFile}</span>
            <span className="text-slate-500">Original (Left) vs AST-Merged (Right)</span>
          </div>
          <DiffEditor
            height="430px"
            theme="vs-dark"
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

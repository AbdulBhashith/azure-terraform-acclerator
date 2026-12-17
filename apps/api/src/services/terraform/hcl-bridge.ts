import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { HclInspectionResult, HclMergeResult } from "@tfai/shared";

export function resolveHclEngineBinary(configuredPath?: string): string {
  if (configuredPath && fs.existsSync(configuredPath)) {
    return configuredPath;
  }
  const binaryName = process.platform === "win32" ? "hcl-engine.exe" : "hcl-engine";
  const candidates = [
    path.resolve(process.cwd(), "engines", "hcl-engine", "bin", binaryName),
    path.resolve(process.cwd(), "../../engines/hcl-engine/bin", binaryName),
    path.resolve(process.cwd(), "../engines/hcl-engine/bin", binaryName)
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Go HCL AST engine binary '${binaryName}' not found. Build it with 'cd engines/hcl-engine && go build -o bin/${binaryName} ./cmd/hcl-engine'.`
  );
}

async function runHclEngine<T>(
  command: "inspect" | "merge",
  payload: unknown,
  binaryPath?: string
): Promise<T> {
  const exe = resolveHclEngineBinary(binaryPath);
  return await new Promise<T>((resolve, reject) => {
    const child = spawn(exe, [command], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim();
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (code !== 0) {
        reject(new Error(`hcl-engine ${command} failed (${code}): ${stderr || stdout}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as T);
      } catch (err) {
        reject(new Error(`Invalid JSON from hcl-engine: ${(err as Error).message}`));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function inspectHclFiles(
  files: Record<string, string>,
  binaryPath?: string
): Promise<HclInspectionResult> {
  return await runHclEngine<HclInspectionResult>("inspect", { files }, binaryPath);
}

export async function mergeHclFiles(
  params: {
    existingFiles: Record<string, string>;
    proposedFiles: Record<string, string>;
    resolutionMode: "safe_merge" | "apply_approved_updates";
    approvedBlockKeys?: string[];
  },
  binaryPath?: string
): Promise<HclMergeResult> {
  return await runHclEngine<HclMergeResult>("merge", params, binaryPath);
}

export async function formatHclRecord(
  files: Record<string, string>,
  binaryPath?: string
): Promise<Record<string, string>> {
  if (Object.keys(files).length === 0) return {};
  const res = await mergeHclFiles(
    { existingFiles: {}, proposedFiles: files, resolutionMode: "safe_merge" },
    binaryPath
  );
  return res.mergedFiles;
}

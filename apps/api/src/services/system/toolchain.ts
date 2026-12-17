import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { ToolchainStatus } from "@tfai/shared";

const execFileAsync = promisify(execFile);

async function probeCommand(
  cmd: string,
  args: string[]
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const res = await execFileAsync(cmd, args, { timeout: 6000, windowsHide: true });
    return { ok: true, stdout: res.stdout.trim(), stderr: res.stderr.trim() };
  } catch (err) {
    const error = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: error.stdout?.trim() ?? "",
      stderr: error.stderr?.trim() ?? error.message ?? "command failed"
    };
  }
}

export async function inspectToolchain(options: {
  terraformBin: string;
  hclEngineBin?: string;
}): Promise<ToolchainStatus> {
  const [gitRes, goRes, tfRes, azVerRes, azAccRes] = await Promise.all([
    probeCommand("git", ["--version"]),
    probeCommand("go", ["version"]),
    probeCommand(options.terraformBin, ["version", "-json"]),
    probeCommand(process.platform === "win32" ? "az.cmd" : "az", ["version", "-o", "json"]),
    probeCommand(process.platform === "win32" ? "az.cmd" : "az", ["account", "show", "-o", "json"])
  ]);

  let tfVersion: string | null = null;
  let tfArchWarning: string | null = null;
  if (tfRes.ok && tfRes.stdout) {
    try {
      const parsed = JSON.parse(tfRes.stdout) as {
        terraform_version?: string;
        platform?: string;
      };
      tfVersion = parsed.terraform_version
        ? `${parsed.terraform_version} (${parsed.platform ?? "unknown"})`
        : null;
      if (parsed.platform === "windows_386") {
        tfArchWarning =
          "Detected 32-bit windows_386 Terraform binary; large multi-provider AI Landing Zone plans/validations may benefit from upgrading to windows_amd64.";
      }
    } catch {
      tfVersion = tfRes.stdout.split("\n")[0] ?? null;
    }
  }

  let azVersion: string | null = null;
  if (azVerRes.ok && azVerRes.stdout) {
    try {
      const parsed = JSON.parse(azVerRes.stdout) as Record<string, string>;
      azVersion = parsed["azure-cli"] ?? null;
    } catch {
      azVersion = null;
    }
  }

  const candidateEnginePath =
    options.hclEngineBin ||
    path.resolve(
      process.cwd(),
      "../../engines/hcl-engine/bin",
      process.platform === "win32" ? "hcl-engine.exe" : "hcl-engine"
    );
  const engineBuilt = fs.existsSync(candidateEnginePath);

  return {
    nodeVersion: process.version,
    git: {
      available: gitRes.ok,
      version: gitRes.ok ? gitRes.stdout : null
    },
    go: {
      available: goRes.ok,
      version: goRes.ok ? goRes.stdout : null
    },
    terraform: {
      available: tfRes.ok,
      version: tfVersion,
      archWarning: tfArchWarning
    },
    azCli: {
      available: azVerRes.ok,
      version: azVersion,
      authenticated: azAccRes.ok
    },
    hclEngine: {
      built: engineBuilt,
      path: engineBuilt ? candidateEnginePath : null
    }
  };
}

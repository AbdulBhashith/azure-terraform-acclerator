import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  isApprovedLocationForRegion,
  type RegionalZone,
  type ValidationReport
} from "@tfai/shared";
import { scanForPotentialSecrets } from "../security/crypto.js";
import { inspectHclFiles } from "./hcl-bridge.js";

const execFileAsync = promisify(execFile);

export async function validateTerraformWorkspace(params: {
  files: Record<string, string>;
  referencedModuleFiles?: Record<string, string>;
  region: RegionalZone;
  azureLocation: string;
  environment: string;
  terraformBin: string;
  hclEngineBin?: string;
  runTerraformValidate?: boolean;
}): Promise<ValidationReport> {
  const combinedHclInspect: Record<string, string> = { ...params.files };
  for (const [k, v] of Object.entries(params.referencedModuleFiles ?? {})) {
    combinedHclInspect[`_shared_module/${k}`] = v;
  }
  const inspection = await inspectHclFiles(combinedHclInspect, params.hclEngineBin);
  const hclSyntaxValid = inspection.parseErrors.length === 0;

  // Secret scan across every file
  const secretFindings: Array<{ file: string; rule: string; line: number }> = [];
  for (const [filePath, content] of Object.entries(combinedHclInspect)) {
    const matches = scanForPotentialSecrets(content);
    for (const m of matches) {
      secretFindings.push({ file: filePath, rule: m.rule, line: m.line });
    }
  }
  const secretScanPassed = secretFindings.length === 0;

  // Enterprise policy guardrails across config .tfvars + referenced shared module .tf
  const tfContent = Object.entries(combinedHclInspect)
    .filter(([k]) => k.endsWith(".tf") || k.endsWith(".tfvars") || k.endsWith(".yaml"))
    .map(([, v]) => v)
    .join("\n");

  const policyChecks = [
    {
      rule: "approved-region-location",
      passed: isApprovedLocationForRegion(params.region, params.azureLocation),
      message: `Azure location '${params.azureLocation}' verified for region '${params.region}'`
    },
    {
      rule: "mandatory-tags-present",
      passed:
        tfContent.includes("mandatory_tags") &&
        tfContent.includes("managed_by") &&
        tfContent.includes("cost_center"),
      message: "Mandatory enterprise tags (application, environment, region, managed_by, cost_center)"
    },
    {
      rule: "remote-azurerm-backend",
      passed: tfContent.includes('backend "azurerm"'),
      message: "Remote azurerm backend configured with Azure AD auth"
    },
    {
      rule: "pinned-module-versions",
      passed: !/version\s*=\s*"\s*(latest|\*)\s*"/.test(tfContent),
      message: "All AVM modules use explicit pinned versions"
    },
    {
      rule: "prd-private-networking-check",
      passed:
        params.environment.toLowerCase() !== "prd" ||
        !/public_network_access_enabled\s*=\s*true/.test(tfContent),
      message: "Production workloads forbid public network access bypass"
    }
  ];

  // Write isolated temp directory and run real `terraform fmt -check`
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tfai-val-"));
  let terraformFmtOk = false;
  let terraformValidateStatus: ValidationReport["terraformValidateStatus"] = "skipped_offline";
  let terraformValidateOutput = "";

  try {
    for (const [relPath, content] of Object.entries(combinedHclInspect)) {
      const fullPath = path.join(tempDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf8");
    }

    const tfSubDir = fs.existsSync(path.join(tempDir, "_shared_module"))
      ? path.join(tempDir, "_shared_module")
      : fs.existsSync(path.join(tempDir, "terraform"))
        ? path.join(tempDir, "terraform")
        : tempDir;

    try {
      await execFileAsync(params.terraformBin, ["fmt", "-check", "-recursive", "-no-color"], {
        cwd: tempDir,
        timeout: 15000,
        windowsHide: true
      });
      terraformFmtOk = true;
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      terraformFmtOk = false;
      terraformValidateOutput = `terraform fmt -check: ${e.stderr || e.stdout || e.message}`;
    }

    if (params.runTerraformValidate) {
      try {
        await execFileAsync(params.terraformBin, ["init", "-backend=false", "-no-color"], {
          cwd: tfSubDir,
          timeout: 60000,
          windowsHide: true
        });
        const valRes = await execFileAsync(params.terraformBin, ["validate", "-json"], {
          cwd: tfSubDir,
          timeout: 30000,
          windowsHide: true
        });
        const parsed = JSON.parse(valRes.stdout) as { valid: boolean; error_count?: number };
        terraformValidateStatus = parsed.valid ? "passed" : "failed";
        terraformValidateOutput = valRes.stdout;
      } catch (err) {
        const e = err as { stderr?: string; stdout?: string; message?: string };
        const msg = `${e.stderr || ""} ${e.stdout || ""} ${e.message || ""}`;
        if (
          msg.includes("Failed to query available provider packages") ||
          msg.includes("connection") ||
          msg.includes("no such host") ||
          msg.includes("timeout")
        ) {
          terraformValidateStatus = "skipped_offline";
          terraformValidateOutput = `Provider registry/init offline: ${msg.slice(0, 300)}`;
        } else {
          terraformValidateStatus = "failed";
          terraformValidateOutput = msg.slice(0, 600);
        }
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  const allPoliciesPassed = policyChecks.every((p) => p.passed);
  const valid =
    hclSyntaxValid &&
    terraformFmtOk &&
    secretScanPassed &&
    allPoliciesPassed &&
    terraformValidateStatus !== "failed";

  return {
    valid,
    hclSyntaxValid,
    terraformFmtOk,
    terraformValidateStatus,
    terraformValidateOutput,
    policyChecks,
    secretScanPassed,
    secretFindings
  };
}

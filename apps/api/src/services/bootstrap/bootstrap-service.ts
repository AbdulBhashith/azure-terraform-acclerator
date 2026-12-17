import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../../config/env.js";
import type { AppDb } from "../../db/database.js";
import { bootstrapRuns } from "../../db/schema.js";
import { inspectActiveAzureSession } from "../azure/azure-cli-service.js";
import {
  buildBlueprintFiles,
  buildSharedLevelStackFiles,
  provisionBlueprintRepository
} from "../landing-zone/hierarchy-service.js";

const execFileAsync = promisify(execFile);

const activeSubscriptionLocks = new Set<string>();

export interface BootstrapExecutionRequest {
  subscriptionId: string;
  tenantId: string;
  location: string;
  storageAccountName: string;
  stateContainerName: string;
  resourceGroupName: string;
  federatedIssuer: string;
  federatedSubject: string;
  gitConnectionId?: string;
  executeLiveAzureApply: boolean;
  seedEnterpriseRepositories: boolean;
}

export interface BootstrapCommandRunner {
  runTerraform(args: string[], cwd: string): Promise<{ stdout: string; stderr: string }>;
}

const defaultTerraformRunner = (terraformBin: string): BootstrapCommandRunner => ({
  async runTerraform(args, cwd) {
    const res = await execFileAsync(terraformBin, args, {
      cwd,
      timeout: 120000,
      windowsHide: true
    });
    return { stdout: res.stdout, stderr: res.stderr };
  }
});

export function secureShredFile(filePath: string): void {
  if (!fs.existsSync(filePath)) return;
  const stats = fs.statSync(filePath);
  if (stats.isFile() && stats.size > 0) {
    const zeros = Buffer.alloc(stats.size, 0);
    fs.writeFileSync(filePath, zeros);
  }
  fs.unlinkSync(filePath);
}

export async function runLevel0Bootstrap(
  db: AppDb,
  config: AppConfig,
  req: BootstrapExecutionRequest,
  customRunner?: BootstrapCommandRunner,
  overrideBackendHcl?: string
) {
  if (activeSubscriptionLocks.has(req.subscriptionId)) {
    throw new Error(
      `Concurrent bootstrap blocked: bootstrap is already active for subscription '${req.subscriptionId}'.`
    );
  }

  activeSubscriptionLocks.add(req.subscriptionId);
  const runId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  const logs: Array<{ stage: string; timestamp: string; message: string }> = [];

  const appendLog = async (stage: string, message: string, status = "running") => {
    logs.push({ stage, timestamp: new Date().toISOString(), message });
    await db
      .update(bootstrapRuns)
      .set({ stage, status, logsJson: JSON.stringify(logs) })
      .where(eq(bootstrapRuns.id, runId));
  };

  await db.insert(bootstrapRuns).values({
    id: runId,
    azureConnectionId: req.subscriptionId,
    gitConnectionId: req.gitConnectionId ?? null,
    stage: "init_local",
    status: "running",
    logsJson: "[]",
    startedAt,
    finishedAt: null
  });

  const runner = customRunner ?? defaultTerraformRunner(config.TERRAFORM_BIN);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tfai-l0-bootstrap-"));
  const tfDir = path.join(tempDir, "stacks", "level0");
  const tempStatePath = path.join(tfDir, "bootstrap-temp.tfstate");

  try {
    // Stage 1: Verify Azure access if live Azure execution requested
    if (req.executeLiveAzureApply && !customRunner) {
      const azSession = await inspectActiveAzureSession();
      if (!azSession.authenticated) {
        throw new Error(
          `Azure authentication required for live bootstrap: ${azSession.error ?? "run 'az login'"}`
        );
      }
      if (azSession.account && azSession.account.id !== req.subscriptionId) {
        throw new Error(
          `Active Azure CLI subscription (${azSession.account.id}) does not match target (${req.subscriptionId}).`
        );
      }
    }

    // Write Level 0 .tfvars (from level0 repo) + Level 0 .tf stack (from shared-avm repo) in temp dir
    const blueprintFiles = buildBlueprintFiles({
      blueprintKey: "level0",
      region: "global",
      storageAccountName: req.storageAccountName,
      federatedSubject: req.federatedSubject
    });
    const stackFiles = buildSharedLevelStackFiles("level0");

    for (const [relPath, content] of Object.entries(blueprintFiles)) {
      const fullPath = path.join(tempDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf8");
    }
    for (const [relPath, content] of Object.entries(stackFiles)) {
      const fullPath = path.join(tfDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, "utf8");
    }

    // Stage 1: Controlled temporary local state backend
    const localBackendTf = `terraform {
  backend "local" {
    path = "bootstrap-temp.tfstate"
  }
}
`;
    fs.writeFileSync(path.join(tfDir, "backend.tf"), localBackendTf, "utf8");

    await appendLog(
      "init_local",
      "Initialized controlled temporary local state backend outside repository."
    );

    if (req.executeLiveAzureApply) {
      await runner.runTerraform(["init", "-input=false", "-no-color"], tfDir);
      await appendLog("init_local", "terraform init (local temporary backend) succeeded.");

      // Stage 2: Provision permanent backend Storage Account, Key Vault, Log Analytics & WIF
      await appendLog(
        "provision_backend",
        "Applying Level 0 foundation (Storage Account, Key Vault, Log Analytics, WIF)..."
      );
      await runner.runTerraform(
        [
          "apply",
          "-auto-approve",
          "-input=false",
          "-var-file=../../environments/global/level0_bootstrap.tfvars",
          "-no-color"
        ],
        tfDir
      );
      await appendLog("provision_backend", "Permanent remote storage backend provisioned.");

      // Stage 3: Switch backend.tf to permanent remote backend and migrate state
      const remoteBackendTf =
        overrideBackendHcl ??
        `terraform {
  backend "azurerm" {
    resource_group_name  = ${JSON.stringify(req.resourceGroupName)}
    storage_account_name = ${JSON.stringify(req.storageAccountName)}
    container_name       = ${JSON.stringify(req.stateContainerName)}
    key                  = "level0/bootstrap/terraform.tfstate"
    use_azuread_auth     = true
  }
}
`;
      fs.writeFileSync(path.join(tfDir, "backend.tf"), remoteBackendTf, "utf8");
      await runner.runTerraform(["init", "-migrate-state", "-force-copy", "-input=false", "-no-color"], tfDir);
      await appendLog(
        "migrate_state",
        "Migrated state to remote backend key 'level0/bootstrap/terraform.tfstate'."
      );

      // Stage 4: Verify remote state
      const stateList = await runner.runTerraform(["state", "list"], tfDir);
      await appendLog(
        "verify_remote",
        `Verified remote state resources (${stateList.stdout.split(/\r?\n/).filter(Boolean).length} entries).`
      );
    } else {
      // Offline / Dry-run validation mode: never claim resources were applied!
      await runner.runTerraform(["fmt", "-check", "-recursive", "-no-color"], tempDir);
      await appendLog(
        "init_local",
        "Validated Level 0 HCL formatting cleanly (dry-run mode; live Azure apply not executed)."
      );
    }

    // Stage 5: Securely shred temporary local state files
    secureShredFile(tempStatePath);
    secureShredFile(`${tempStatePath}.backup`);
    await appendLog("cleanup_local", "Securely shredded temporary local bootstrap state files.");

    // Stage 6: Seed enterprise Git repositories if requested and connected
    const seededRepos: string[] = [];
    if (req.seedEnterpriseRepositories && req.gitConnectionId) {
      for (const bpKey of ["shared-avm", "shared-pipelines", "level0", "level1"]) {
        const res = await provisionBlueprintRepository(db, config, {
          gitConnectionId: req.gitConnectionId,
          blueprintKey: bpKey,
          createPullRequest: true,
          storageAccountName: req.storageAccountName,
          federatedSubject: req.federatedSubject
        });
        seededRepos.push(res.repository.name);
      }
      await appendLog(
        "seed_repos",
        `Initialized foundation repositories via PRs: ${seededRepos.join(", ")}`
      );
    }

    const finishedAt = new Date().toISOString();
    await db
      .update(bootstrapRuns)
      .set({
        stage: req.seedEnterpriseRepositories ? "seed_repos" : "cleanup_local",
        status: req.executeLiveAzureApply ? "succeeded" : "validated_dry_run",
        logsJson: JSON.stringify(logs),
        finishedAt
      })
      .where(eq(bootstrapRuns.id, runId));

    return {
      runId,
      status: req.executeLiveAzureApply ? "succeeded" : "validated_dry_run",
      seededRepos,
      logs
    };
  } catch (err) {
    await db
      .update(bootstrapRuns)
      .set({
        status: "failed",
        logsJson: JSON.stringify([
          ...logs,
          { stage: "error", timestamp: new Date().toISOString(), message: (err as Error).message }
        ]),
        finishedAt: new Date().toISOString()
      })
      .where(eq(bootstrapRuns.id, runId));
    throw err;
  } finally {
    secureShredFile(tempStatePath);
    secureShredFile(`${tempStatePath}.backup`);
    fs.rmSync(tempDir, { recursive: true, force: true });
    activeSubscriptionLocks.delete(req.subscriptionId);
  }
}

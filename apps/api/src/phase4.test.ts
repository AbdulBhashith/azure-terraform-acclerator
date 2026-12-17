import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";

describe("Phase 4 Terraform Generation, Incremental .tfvars AST Merge & Validation", () => {
  let built: BuiltApp;
  let devCookie: string;

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      DB_DIALECT: "sqlite",
      SQLITE_PATH: ":memory:",
      TFAI_TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
      TFAI_SESSION_SECRET: "test-session-secret-with-at-least-32-characters"
    });
    built = await buildApp(config);

    const login = await built.app.inject({
      method: "POST",
      url: "/api/auth/session",
      payload: { email: "codegen@contoso.com", displayName: "Dev Eng", role: "developer" }
    });
    devCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("Scenario 3 & 5: Generates resource-named .tfvars only (zero .tf in Level 3 repo), keeps shared aks.tf separate, and isolates UAT from DEV", async () => {
    const devRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "aks",
        level: "level3",
        workloadKind: "ai-agent",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-AI-01",
        properties: {
          kubernetes_version: "1.30",
          system_node_vm_size: "Standard_D4s_v5",
          system_node_count: 3,
          private_cluster_enabled: true
        }
      }
    });
    expect(devRes.statusCode).toBe(200);
    const devJson = devRes.json();

    expect(devJson.repositoryName).toBe("azure-level3-ai-agent-terasmus-asia");
    expect(devJson.stateKey).toBe("level3/ai-agent/terasmus/asia/dev/infrastructure.tfstate");
    expect(devJson.validation.hclSyntaxValid).toBe(true);
    expect(devJson.validation.terraformFmtOk).toBe(true);
    expect(devJson.validation.secretScanPassed).toBe(true);
    expect(devJson.validation.valid).toBe(true);

    const fileKeys = Object.keys(devJson.mergeResult.mergedFiles);
    expect(fileKeys).toContain("environments/dev/aks.tfvars");
    expect(fileKeys.some((k) => k.endsWith(".tf"))).toBe(false);
    expect(fileKeys).not.toContain("environments/uat/aks.tfvars");
    expect(fileKeys).not.toContain("environments/prd/aks.tfvars");

    // Shared referenced module exists cleanly as aks.tf (never main.tf)
    expect(devJson.referencedModuleFiles["aks.tf"]).toContain(
      'source  = "Azure/avm-res-containerservice-managedcluster/azurerm"'
    );
    expect(devJson.referencedModuleFiles["aks.tf"]).toContain('version = "0.11.0"');

    // Add UAT environment later while passing existing files; DEV tfvars must remain untouched
    const uatRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "aks",
        level: "level3",
        workloadKind: "ai-agent",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "uat",
        costCenter: "CC-AI-01",
        properties: { kubernetes_version: "1.30" },
        existingFiles: devJson.mergeResult.mergedFiles
      }
    });
    expect(uatRes.statusCode).toBe(200);
    const uatJson = uatRes.json();
    expect(uatJson.mergeResult.status).toBe("merged");
    expect(uatJson.mergeResult.mergedFiles["environments/dev/aks.tfvars"]).toBe(
      devJson.mergeResult.mergedFiles["environments/dev/aks.tfvars"]
    );
    expect(uatJson.mergeResult.mergedFiles["environments/uat/aks.tfvars"]).toMatch(
      /environment\s+=\s+"uat"/
    );
  }, 20000);

  it("Scenario 4: Creates virtual_machines.tfvars and storage_account.tfvars without overwriting, detects attribute conflicts, and rolls back", async () => {
    const vmRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "virtual-machines",
        level: "level3",
        workloadKind: "app",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-VM-01",
        properties: { sku_size: "Standard_D4s_v5", os_type: "Linux" }
      }
    });
    expect(vmRes.statusCode).toBe(200);
    const vmFiles = { ...vmRes.json().mergeResult.mergedFiles } as Record<string, string>;
    expect(vmFiles["environments/dev/virtual_machines.tfvars"]).toContain('virtual_machines_sku_size');
    vmFiles["environments/dev/virtual_machines.tfvars"] =
      `# Custom team VM note preserved\n${vmFiles["environments/dev/virtual_machines.tfvars"]}`;

    const stRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "storage-account",
        level: "level3",
        workloadKind: "app",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-VM-01",
        properties: { account_replication_type: "ZRS" },
        existingFiles: vmFiles
      }
    });

    expect(stRes.statusCode).toBe(200);
    const stJson = stRes.json();
    expect(stJson.mergeResult.status).toBe("merged");
    expect(stJson.validation.terraformFmtOk).toBe(true);
    expect(Object.keys(stJson.mergeResult.mergedFiles)).toContain(
      "environments/dev/virtual_machines.tfvars"
    );
    expect(Object.keys(stJson.mergeResult.mergedFiles)).toContain(
      "environments/dev/storage_account.tfvars"
    );
    expect(stJson.mergeResult.mergedFiles["environments/dev/virtual_machines.tfvars"]).toContain(
      "# Custom team VM note preserved"
    );

    // Conflict detection inside environments/dev/storage_account.tfvars
    const conflictingSt = (
      stJson.mergeResult.mergedFiles["environments/dev/storage_account.tfvars"] as string
    ).replace(
      /storage_account_account_replication_type\s*=\s*"ZRS"/,
      'storage_account_account_replication_type = "GRS"'
    );

    const conflictRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "storage-account",
        level: "level3",
        workloadKind: "app",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-VM-01",
        properties: { account_replication_type: "ZRS" },
        existingFiles: {
          "environments/dev/storage_account.tfvars": conflictingSt
        }
      }
    });
    expect(conflictRes.statusCode).toBe(200);
    const conflictJson = conflictRes.json();
    expect(conflictJson.mergeResult.status).toBe("conflict");
    expect(conflictJson.mergeResult.requiresManualReview).toBe(true);
    expect(conflictJson.mergeResult.conflicts[0].key).toBe(
      "attr.storage_account_account_replication_type"
    );

    // Verify commit of conflict_blocked changeset is refused (409)
    const blockedCommit = await built.app.inject({
      method: "POST",
      url: `/api/terraform/changesets/${conflictJson.changesetId}/commit`,
      headers: { cookie: devCookie },
      payload: {
        gitConnectionId: "any",
        organization: "org",
        repositoryName: "repo",
        baseBranch: "main"
      }
    });
    expect(blockedCommit.statusCode).toBe(409);

    // Explicit approval resolves conflict cleanly
    const approvedRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "storage-account",
        level: "level3",
        workloadKind: "app",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-VM-01",
        properties: { account_replication_type: "ZRS" },
        existingFiles: {
          "environments/dev/storage_account.tfvars": conflictingSt
        },
        resolutionMode: "apply_approved_updates",
        approvedBlockKeys: ["attr.storage_account_account_replication_type"]
      }
    });
    expect(approvedRes.json().mergeResult.status).toBe("merged");

    // Rollback snapshot restores pre-merge contents
    const rb = await built.app.inject({
      method: "POST",
      url: `/api/terraform/changesets/${stJson.changesetId}/rollback`,
      headers: { cookie: devCookie },
      payload: {}
    });
    expect(rb.statusCode).toBe(200);
    expect(rb.json().restoredFiles["environments/dev/virtual_machines.tfvars"]).toBe(
      vmFiles["environments/dev/virtual_machines.tfvars"]
    );
  }, 20000);

  it("Rejects unapproved Azure physical location for the selected region", async () => {
    const res = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "aks",
        level: "level3",
        workloadKind: "app",
        application: "terasmus",
        region: "asia",
        azureLocation: "eastus2",
        environment: "dev",
        costCenter: "CC-01"
      }
    });
    expect(res.statusCode).toBe(400);
  });
});

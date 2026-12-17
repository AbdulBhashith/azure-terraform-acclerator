import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";

describe("Phase 4 Terraform Generation, Incremental HCL AST Merge & Validation", () => {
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

  it("Scenario 3 & 5: Generates valid AVM AKS Terraform with only DEV environment folder, then adds UAT without altering DEV", async () => {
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
    expect(fileKeys).toContain("environments/dev/terraform.tfvars");
    expect(fileKeys).not.toContain("environments/uat/terraform.tfvars");
    expect(fileKeys).not.toContain("environments/prd/terraform.tfvars");
    expect(devJson.mergeResult.mergedFiles["terraform/main.tf"]).toContain(
      'source  = "Azure/avm-res-containerservice-managedcluster/azurerm"'
    );
    expect(devJson.mergeResult.mergedFiles["terraform/main.tf"]).toContain('version = "0.11.0"');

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
    expect(uatJson.mergeResult.mergedFiles["environments/dev/terraform.tfvars"]).toBe(
      devJson.mergeResult.mergedFiles["environments/dev/terraform.tfvars"]
    );
    expect(uatJson.mergeResult.mergedFiles["environments/uat/terraform.tfvars"]).toMatch(
      /environment\s+=\s+"uat"/
    );
  });

  it("Scenario 4: Incrementally adds Key Vault without overwriting AKS or comments, and blocks conflicts until approved", async () => {
    const existingMain = `# Custom platform team comment preserved
data "azurerm_client_config" "current" {}

locals {
  name_prefix = "\${var.application}-\${var.region}-\${var.environment}"
  mandatory_tags = merge(
    {
      application        = var.application
      environment        = var.environment
      region             = var.region
      landing_zone_level = "level3"
      managed_by         = "terraform"
      cost_center        = var.cost_center
    },
    var.tags
  )
}

resource "azurerm_resource_group" "workload" {
  name     = "rg-\${local.name_prefix}"
  location = var.location
  tags     = local.mandatory_tags
}

module "aks" {
  source              = "Azure/avm-res-containerservice-managedcluster/azurerm"
  version             = "0.11.0"
  name                = "aks-\${local.name_prefix}"
  location            = var.location
  parent_id           = azurerm_resource_group.workload.id
  kubernetes_version  = "1.30"
  tags                = local.mandatory_tags
}
`;

    const kvRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "key-vault",
        level: "level3",
        workloadKind: "ai-agent",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-AI-01",
        properties: { sku_name: "standard", purge_protection_enabled: true },
        existingFiles: {
          "terraform/main.tf": existingMain
        }
      }
    });

    expect(kvRes.statusCode).toBe(200);
    const kvJson = kvRes.json();
    expect(kvJson.mergeResult.status).toBe("merged");
    expect(kvJson.validation.terraformFmtOk).toBe(true);
    const mergedMain = kvJson.mergeResult.mergedFiles["terraform/main.tf"] as string;
    expect(mergedMain).toContain("# Custom platform team comment preserved");
    expect(mergedMain).toContain('module "aks"');
    expect(mergedMain).toContain('module "key_vault"');

    // Now test conflict detection when an existing module is modified
    const conflictingMain = mergedMain.replace('sku_name                      = var.key_vault_sku_name', 'sku_name                      = "premium"');
    const conflictRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview",
      headers: { cookie: devCookie },
      payload: {
        catalogKey: "key-vault",
        level: "level3",
        workloadKind: "ai-agent",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-AI-01",
        properties: { sku_name: "standard" },
        existingFiles: {
          "terraform/main.tf": conflictingMain
        }
      }
    });

    expect(conflictRes.statusCode).toBe(200);
    const conflictJson = conflictRes.json();
    expect(conflictJson.mergeResult.status).toBe("conflict");
    expect(conflictJson.mergeResult.requiresManualReview).toBe(true);
    expect(conflictJson.mergeResult.conflicts[0].key).toBe("module.key_vault");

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
        catalogKey: "key-vault",
        level: "level3",
        workloadKind: "ai-agent",
        application: "Terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-AI-01",
        properties: { sku_name: "standard" },
        existingFiles: {
          "terraform/main.tf": conflictingMain
        },
        resolutionMode: "apply_approved_updates",
        approvedBlockKeys: ["module.key_vault"]
      }
    });
    expect(approvedRes.json().mergeResult.status).toBe("merged");

    // Rollback snapshot restores pre-merge contents
    const rb = await built.app.inject({
      method: "POST",
      url: `/api/terraform/changesets/${kvJson.changesetId}/rollback`,
      headers: { cookie: devCookie },
      payload: {}
    });
    expect(rb.statusCode).toBe(200);
    expect(rb.json().restoredFiles["terraform/main.tf"]).toBe(existingMain);
  });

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

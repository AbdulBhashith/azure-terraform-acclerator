import crypto from "node:crypto";
import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import { buildSharedLevelStackFiles } from "./services/landing-zone/hierarchy-service.js";
import { buildResourceTerraformModuleFile } from "./services/terraform/generator.js";
import { getCatalogModuleByKey } from "./services/catalog/catalog-service.js";

describe("Phase 10 Guided Workflow, Full AVM Inputs, Level 1 Central Governance & Multi-Resource PR", () => {
  let built: BuiltApp;
  let adminCookie: string;
  let mockServer: http.Server;
  let mockGhBaseUrl: string;

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/user") {
        res.setHeader("x-oauth-scopes", "repo, read:org");
        res.end(JSON.stringify({ id: 1, login: "octo-admin" }));
        return;
      }
      if (req.url === "/user/orgs") {
        res.end(JSON.stringify([{ id: 10, login: "contoso-test" }]));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: "Not found" }));
    });
    await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
    const addr = mockServer.address() as { port: number };
    mockGhBaseUrl = `http://127.0.0.1:${addr.port}`;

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
      payload: { email: "lead@enterprise.com", displayName: "Lead Architect", role: "admin" }
    });
    adminCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  it("exposes complete official Terraform Registry mandatory & optional AVM inputs", async () => {
    const vm = await getCatalogModuleByKey(built.dbCtx.db, "virtual-machines");
    expect(vm).not.toBeNull();
    // Official Registry has 80+ inputs beyond curated 6
    expect(vm!.inputsSchema.length).toBeGreaterThan(50);
    expect(vm!.inputsSchema.some((f) => f.required)).toBe(true);
    expect(vm!.inputsSchema.some((f) => !f.required)).toBe(true);
    expect(vm!.inputsSchema.some((f) => f.name === "tags")).toBe(true);
  });

  it("centralizes Terraform providers & versions in Level 1 and omits duplicates from resource & Level 3 files", async () => {
    const l1Files = buildSharedLevelStackFiles("level1");
    expect(l1Files["versions.tf"]).toContain('backend "azurerm"');
    expect(l1Files["providers.tf"]).toContain('provider "azurerm"');

    const vm = (await getCatalogModuleByKey(built.dbCtx.db, "virtual-machines"))!;
    const vmMod = buildResourceTerraformModuleFile(vm);
    expect(vmMod.tfContent).not.toContain('provider "azurerm"');
    expect(vmMod.tfContent).toContain("Level 1 Governance");
  });

  it("enforces sequential Setup -> Level 0 -> Level 1 -> Level 2 -> Level 3 progression without requiring Azure subscription", async () => {
    const initial = await built.app.inject({ method: "GET", url: "/api/workflow/state" });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().progress.currentStage).toBe("setup");

    // Skipping straight to Level 0 before Git + AVM setup is rejected cleanly
    const blockedL0 = await built.app.inject({
      method: "POST",
      url: "/api/workflow/stage/level0/complete",
      headers: { cookie: adminCookie },
      payload: { provisionRepos: false }
    });
    expect(blockedL0.statusCode).toBe(409);

    // Connect Git via local ephemeral GitHub REST server (skip Azure subscription completely)
    const gitRes = await built.app.inject({
      method: "POST",
      url: "/api/git/connections",
      headers: { cookie: adminCookie },
      payload: {
        provider: "github",
        authMethod: "pat_encrypted",
        organization: "contoso-test",
        baseUrl: mockGhBaseUrl,
        token: "ghp_local_mock_server_token"
      }
    });
    expect(gitRes.statusCode).toBe(201);

    // Complete AVM sync without pushing live to dummy GitHub
    const avmSetup = await built.app.inject({
      method: "POST",
      url: "/api/workflow/setup/complete-avm",
      headers: { cookie: adminCookie },
      payload: { provisionSharedRepos: false, refreshFromUpstream: false }
    });
    expect(avmSetup.statusCode).toBe(200);
    expect(avmSetup.json().progress.currentStage).toBe("level0");
    expect(avmSetup.json().progress.subscriptionConfigured).toBe(false);

    // Out-of-order Level 2 must fail until Level 0 & Level 1 complete
    const blockedL2 = await built.app.inject({
      method: "POST",
      url: "/api/workflow/stage/level2/complete",
      headers: { cookie: adminCookie },
      payload: { provisionRepos: false, regions: ["asia"] }
    });
    expect(blockedL2.statusCode).toBe(409);

    // Complete Level 0 -> Level 1 -> Level 2 in exact order
    const okL0 = await built.app.inject({
      method: "POST",
      url: "/api/workflow/stage/level0/complete",
      headers: { cookie: adminCookie },
      payload: { provisionRepos: false }
    });
    expect(okL0.statusCode).toBe(200);
    expect(okL0.json().progress.currentStage).toBe("level1");

    const okL1 = await built.app.inject({
      method: "POST",
      url: "/api/workflow/stage/level1/complete",
      headers: { cookie: adminCookie },
      payload: { provisionRepos: false }
    });
    expect(okL1.statusCode).toBe(200);
    expect(okL1.json().progress.currentStage).toBe("level2");

    const okL2 = await built.app.inject({
      method: "POST",
      url: "/api/workflow/stage/level2/complete",
      headers: { cookie: adminCookie },
      payload: { provisionRepos: false, regions: ["americas", "asia"] }
    });
    expect(okL2.statusCode).toBe(200);
    expect(okL2.json().progress.currentStage).toBe("level3");
    expect(okL2.json().progress.selectedLevel2Regions).toEqual(["americas", "asia"]);
  });

  it("supports backend multi-resource synthesis into one changeset (.tfvars-only)", async () => {
    const batchRes = await built.app.inject({
      method: "POST",
      url: "/api/terraform/preview-batch",
      headers: { cookie: adminCookie },
      payload: {
        resources: [
          { catalogKey: "virtual-machines", properties: { sku_size: "Standard_D4s_v5" } },
          { catalogKey: "storage-account", properties: { account_replication_type: "ZRS" } }
        ],
        level: "level3",
        workloadKind: "app",
        application: "terasmus",
        region: "asia",
        azureLocation: "southeastasia",
        environment: "dev",
        costCenter: "CC-MULTI-01"
      }
    });
    expect(batchRes.statusCode).toBe(200);
    const json = batchRes.json();
    expect(json.resourcesSummary).toHaveLength(2);
    const mergedKeys = Object.keys(json.mergeResult.mergedFiles);
    expect(mergedKeys).toContain("environments/dev/virtual_machines.tfvars");
    expect(mergedKeys).toContain("environments/dev/storage_account.tfvars");
    expect(mergedKeys.some((k) => k.endsWith(".tf"))).toBe(false);
    expect(json.validation.terraformFmtOk).toBe(true);
    expect(json.validation.valid).toBe(true);
    expect(json.mergeResult.mergedFiles["environments/dev/virtual_machines.tfvars"]).toContain(
      "create_resource_group"
    );
  }, 20000);

  it("supports VMSS, Public IP (>32-char branch slugs), RG mapping, dependencies, and discovered-resources endpoint", async () => {
    for (const key of ["avm-res-compute-virtualmachinescaleset", "avm-res-network-publicipaddress"]) {
      const res = await built.app.inject({
        method: "POST",
        url: "/api/terraform/preview",
        headers: { cookie: adminCookie },
        payload: {
          catalogKey: key,
          level: "level3",
          workloadKind: "app",
          application: "terasmus",
          region: "americas",
          azureLocation: "eastus2",
          environment: "dev",
          costCenter: "CC-NET-01",
          resourceGroup: { mode: "use_existing", name: "rg-platform-eu2-dev" },
          dependencies: { vnetName: "vnet-hub-eu2", nsgName: "nsg-vmss-eu2", nicName: "nic-vmss-01" },
          properties: {}
        }
      });
      expect(res.statusCode).toBe(200);
      const j = res.json();
      expect(j.repositoryName).toBe("azure-level3-app-terasmus-eu2");
      expect(j.validation.valid).toBe(true);
    }

    const disc = await built.app.inject({
      method: "GET",
      url: "/api/terraform/discovered-resources"
    });
    expect(disc.statusCode).toBe(200);
    expect(
      disc.json().resourceGroups.some((rg: { name: string }) => rg.name === "rg-platform-eu2-dev")
    ).toBe(true);
  }, 20000);

  it("includes Hub VNet, Spoke VNet, bidirectional peering, and AVM hub-and-spoke pattern in Level 2", async () => {
    const l2Stack = buildSharedLevelStackFiles("level2");
    expect(l2Stack["level2_regional.tf"]).toContain('module "hub_vnet"');
    expect(l2Stack["level2_regional.tf"]).toContain('module "spoke_vnet"');
    expect(l2Stack["level2_regional.tf"]).toContain("create_reverse_peering               = true");
    expect(l2Stack["level2_regional.tf"]).toContain(
      "Azure/avm-ptn-alz-connectivity-hub-and-spoke-vnet/azurerm"
    );
  });
});

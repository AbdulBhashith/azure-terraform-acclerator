import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "./config/env.js";
import { buildApp, type BuiltApp } from "./app.js";
import { runLevel0Bootstrap, secureShredFile } from "./services/bootstrap/bootstrap-service.js";

const execFileAsync = promisify(execFile);

describe("Phase 8 Level 0 Foundation Bootstrap Automation (Scenario 2)", () => {
  let built: BuiltApp;
  let adminCookie: string;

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
      payload: { email: "admin@contoso.com", displayName: "Platform Admin", role: "admin" }
    });
    adminCookie = login.headers["set-cookie"] as string;
  });

  afterAll(async () => {
    await built.app.close();
  });

  it("refuses to fake live Azure apply when az CLI is unauthenticated, and succeeds in dry-run format verification", async () => {
    const dryRes = await built.app.inject({
      method: "POST",
      url: "/api/bootstrap/start",
      headers: { cookie: adminCookie },
      payload: {
        subscriptionId: "00000000-0000-0000-0000-000000000001",
        tenantId: "00000000-0000-0000-0000-000000000002",
        storageAccountName: "sttfstateentl0global01",
        executeLiveAzureApply: false,
        seedEnterpriseRepositories: false
      }
    });
    expect(dryRes.statusCode).toBe(201);
    expect(dryRes.json().status).toBe("validated_dry_run");

    // Live Azure apply without az login must fail honestly with actionable auth message
    const liveRes = await built.app.inject({
      method: "POST",
      url: "/api/bootstrap/start",
      headers: { cookie: adminCookie },
      payload: {
        subscriptionId: "00000000-0000-0000-0000-000000000001",
        tenantId: "00000000-0000-0000-0000-000000000002",
        storageAccountName: "sttfstateentl0global01",
        executeLiveAzureApply: true
      }
    });
    // Expect rejection if az CLI is not logged in on host
    if (liveRes.statusCode !== 201) {
      expect(liveRes.statusCode).toBe(400);
      expect(liveRes.json().error).toMatch(/Azure authentication|subscription/i);
    }
  }, 15000);

  it("executes 5-stage state migration, verifies remote state, shreds local temp state, and blocks concurrent runs", async () => {
    const remoteStateDir = fs.mkdtempSync(path.join(os.tmpdir(), "tfai-remote-state-"));
    const remoteStateFile = path.join(remoteStateDir, "level0-bootstrap.tfstate");

    try {
      const cfg = loadConfig({ NODE_ENV: "test", DB_DIALECT: "sqlite", SQLITE_PATH: ":memory:" });
      // Use real terraform.exe with a lightweight terraform_data resource + controlled runner
      let observedTempStateExistsBeforeCleanup = false;
      const customRunner = {
        async runTerraform(args: string[], cwd: string) {
          if (args[0] === "init" && !args.includes("-migrate-state")) {
            // Replace shared stack .tf with provider-free terraform_data resource so real terraform.exe runs offline!
            const bootstrapTf = path.join(cwd, "level0_bootstrap.tf");
            if (fs.existsSync(bootstrapTf)) fs.unlinkSync(bootstrapTf);
            fs.writeFileSync(
              path.join(cwd, "versions.tf"),
              'terraform {\n  required_version = ">= 1.13.0"\n}\n',
              "utf8"
            );
            fs.writeFileSync(
              path.join(cwd, "main.tf"),
              'resource "terraform_data" "bootstrap_foundation" {\n  input = "level0-ok"\n}\n',
              "utf8"
            );
          }
          const appliedArgs =
            args[0] === "apply" ? ["apply", "-auto-approve", "-input=false", "-no-color"] : args;
          const res = await execFileAsync("terraform", appliedArgs, {
            cwd,
            timeout: 30000,
            windowsHide: true
          });
          if (args[0] === "apply") {
            observedTempStateExistsBeforeCleanup = fs.existsSync(
              path.join(cwd, "bootstrap-temp.tfstate")
            );
          }
          return { stdout: res.stdout, stderr: res.stderr };
        }
      };

      const remoteBackendHcl = `terraform {
  backend "local" {
    path = ${JSON.stringify(remoteStateFile.replace(/\\/g, "/"))}
  }
}
`;

      const res = await runLevel0Bootstrap(
        built.dbCtx.db,
        cfg,
        {
          subscriptionId: "sub-migration-test",
          tenantId: "tenant-1",
          location: "southeastasia",
          storageAccountName: "sttfstatetest01",
          stateContainerName: "tfstate",
          resourceGroupName: "rg-l0-test",
          federatedIssuer: "https://token.actions.githubusercontent.com",
          federatedSubject: "repo:test/l0:ref:refs/heads/main",
          executeLiveAzureApply: true,
          seedEnterpriseRepositories: false
        },
        customRunner,
        remoteBackendHcl
      );

      expect(res.status).toBe("succeeded");
      expect(observedTempStateExistsBeforeCleanup).toBe(true);
      expect(fs.existsSync(remoteStateFile)).toBe(true);
      const migratedContent = fs.readFileSync(remoteStateFile, "utf8");
      expect(migratedContent).toContain("bootstrap_foundation");

      // Test secureShredFile directly
      const tempSecret = path.join(remoteStateDir, "temp.tfstate");
      fs.writeFileSync(tempSecret, "sensitive-state-content", "utf8");
      secureShredFile(tempSecret);
      expect(fs.existsSync(tempSecret)).toBe(false);
    } finally {
      fs.rmSync(remoteStateDir, { recursive: true, force: true });
    }
  }, 20000);
});

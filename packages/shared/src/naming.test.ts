import { describe, expect, it } from "vitest";
import {
  deriveAllEnterpriseNames,
  derivePipelineName,
  deriveRepositoryName,
  deriveSecureFileName,
  deriveStateKey,
  deriveVariableGroupName,
  formatEnterprisePullRequestTitle,
  formatFeatureBranchName,
  isApprovedLocationForRegion,
  validateEnterpriseRepoName
} from "./naming.js";

describe("Enterprise naming & state key derivation", () => {
  it("derives Level 0, Level 1, and Level 2 names matching enterprise spec", () => {
    expect(deriveAllEnterpriseNames({ level: "level0", region: "global" })).toEqual({
      repositoryName: "azure-level0-bootstrap",
      pipelineName: "PL-L0-BOOTSTRAP-GLOBAL-DEPLOY",
      variableGroupName: "VG-L0-BOOTSTRAP-GLOBAL",
      secureFileName: "SF-L0-BOOTSTRAP-GLOBAL",
      stateKey: "level0/bootstrap/terraform.tfstate"
    });

    expect(deriveAllEnterpriseNames({ level: "level1", region: "global" })).toEqual({
      repositoryName: "azure-level1-governance",
      pipelineName: "PL-L1-GOVERNANCE-GLOBAL-DEPLOY",
      variableGroupName: "VG-L1-GOVERNANCE-GLOBAL",
      secureFileName: "SF-L1-GOVERNANCE-GLOBAL",
      stateKey: "level1/governance/terraform.tfstate"
    });

    expect(deriveAllEnterpriseNames({ level: "level2", region: "asia" })).toEqual({
      repositoryName: "azure-level2-asia",
      pipelineName: "PL-L2-NETWORK-ASIA-DEPLOY",
      variableGroupName: "VG-L2-NETWORK-ASIA",
      secureFileName: "SF-L2-NETWORK-ASIA",
      stateKey: "level2/asia/network/terraform.tfstate"
    });
  });

  it("derives Regional AI Gateway names matching enterprise spec", () => {
    expect(
      deriveAllEnterpriseNames({ level: "platform_ai_gateway", region: "asia", environment: "prd" })
    ).toEqual({
      repositoryName: "azure-platform-ai-gateway-asia",
      pipelineName: "PL-PLATFORM-AI-GATEWAY-ASIA-DEPLOY",
      variableGroupName: "VG-PLATFORM-AI-GATEWAY-ASIA-PRD",
      secureFileName: "SF-PLATFORM-AI-GATEWAY-ASIA-PRD",
      stateKey: "platform/ai-gateway/asia/prd/infrastructure.tfstate"
    });
  });

  it("derives Level 3 AI Agent and Traditional AI names matching enterprise spec", () => {
    const terasmusDev = deriveAllEnterpriseNames({
      level: "level3",
      workloadKind: "ai-agent",
      application: "Terasmus",
      region: "asia",
      environment: "dev"
    });
    expect(terasmusDev).toEqual({
      repositoryName: "azure-level3-ai-agent-terasmus-asia",
      pipelineName: "PL-L3-AI-AGENT-TERASMUS-ASIA-DEPLOY",
      variableGroupName: "VG-L3-AI-AGENT-TERASMUS-ASIA-DEV",
      secureFileName: "SF-L3-AI-AGENT-TERASMUS-ASIA-DEV",
      stateKey: "level3/ai-agent/terasmus/asia/dev/infrastructure.tfstate"
    });

    expect(
      deriveStateKey({
        level: "level3",
        workloadKind: "ai-ml",
        application: "forecasting",
        region: "asia",
        environment: "dev"
      })
    ).toBe("level3/ai-ml/forecasting/asia/dev/infrastructure.tfstate");
  });

  it("formats feature branches and PR titles strictly", () => {
    expect(
      formatFeatureBranchName({
        application: "Terasmus",
        region: "asia",
        environment: "dev",
        resourceSlug: "aks"
      })
    ).toBe("feature/terasmus-asia-dev-aks");

    expect(
      formatFeatureBranchName({
        application: "Terasmus",
        region: "asia",
        environment: "dev",
        resourceSlug: "avm-res-compute-virtualmachinescaleset"
      })
    ).toBe("feature/terasmus-asia-dev-avm-res-compute-virtualmachinescaleset");

    expect(
      deriveRepositoryName({
        level: "level3",
        workloadKind: "app",
        application: "Terasmus",
        region: "americas",
        azureLocation: "eastus"
      })
    ).toBe("azure-level3-app-terasmus-eu");

    expect(
      deriveRepositoryName({
        level: "level3",
        workloadKind: "app",
        application: "Terasmus",
        region: "americas",
        azureLocation: "eastus2"
      })
    ).toBe("azure-level3-app-terasmus-eu2");

    expect(
      formatEnterprisePullRequestTitle({
        level: "level3",
        workloadKind: "ai-agent",
        application: "terasmus",
        region: "asia",
        environment: "dev",
        summary: "Add AKS infrastructure"
      })
    ).toBe("[L3][AI-AGENT][TERASMUS][ASIA][DEV] Add AKS infrastructure");
  });

  it("validates repository names and regional locations", () => {
    expect(validateEnterpriseRepoName("azure-shared-avm-enterprise-modules")).toBe(true);
    expect(validateEnterpriseRepoName("azure-level3-ai-rag-knowledge-asia")).toBe(true);
    expect(validateEnterpriseRepoName("random-my-repo")).toBe(false);
    expect(isApprovedLocationForRegion("asia", "southeastasia")).toBe(true);
    expect(isApprovedLocationForRegion("asia", "eastus2")).toBe(false);
  });

  it("rejects invalid global scope for Level 2 / Level 3 / AI Gateway", () => {
    expect(() => deriveRepositoryName({ level: "level2", region: "global" })).toThrow();
    expect(() => derivePipelineName({ level: "platform_ai_gateway", region: "global" })).toThrow();
    expect(() => deriveVariableGroupName({ level: "level3", region: "asia" })).toThrow();
    expect(() => deriveSecureFileName({ level: "level3", region: "asia", workloadKind: "app" })).toThrow();
  });
});

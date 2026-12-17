import { z } from "zod";
import type { EnterpriseRegion, HierarchyLevel, Level3WorkloadKind, RegionalZone } from "./types.js";

export const APPROVED_REGIONAL_ZONES = ["americas", "asia", "australia"] as const;

export const REGION_AZURE_LOCATIONS: Record<RegionalZone, readonly string[]> = {
  americas: ["eastus", "eastus2", "centralus", "westus2", "canadacentral"],
  asia: ["southeastasia", "eastasia", "japaneast", "koreacentral"],
  australia: ["australiaeast", "australiasoutheast"]
};

export const AZURE_LOCATION_CODES: Record<string, string> = {
  eastus: "eu",
  eastus2: "eu2",
  westus: "wu",
  westus2: "wu2",
  centralus: "cu",
  canadacentral: "cc",
  southeastasia: "sea",
  eastasia: "ea",
  japaneast: "jpe",
  koreacentral: "kc",
  australiaeast: "ae",
  australiasoutheast: "ase"
};

export function getAzureLocationCode(azureLocation?: string): string {
  if (!azureLocation) return "";
  const norm = azureLocation.trim().toLowerCase();
  return AZURE_LOCATION_CODES[norm] ?? normalizeToken(norm).slice(0, 6);
}

export const SHARED_REPOSITORIES = [
  "azure-shared-avm-enterprise-modules",
  "azure-shared-pipeline-templates"
] as const;

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]{2}$/, "Use lowercase alphanumeric and hyphens only");

export const environmentCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(16)
  .regex(/^[a-z][a-z0-9-]*$/, "Environment code must be lowercase alphanumeric");

export interface NamingSpecInput {
  level: HierarchyLevel;
  region: EnterpriseRegion;
  azureLocation?: string;
  workloadKind?: Level3WorkloadKind;
  application?: string;
  environment?: string;
  component?: string;
}

export interface DerivedEnterpriseNames {
  repositoryName: string;
  pipelineName: string;
  variableGroupName: string;
  secureFileName: string;
  stateKey: string;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
}

function upperToken(value: string): string {
  return normalizeToken(value).toUpperCase();
}

export function isApprovedLocationForRegion(region: RegionalZone, azureLocation: string): boolean {
  return REGION_AZURE_LOCATIONS[region].includes(azureLocation.trim().toLowerCase());
}

export function deriveRepositoryName(input: NamingSpecInput): string {
  const region = input.region;
  switch (input.level) {
    case "level0":
      return "azure-level0-bootstrap";
    case "level1":
      return "azure-level1-governance";
    case "level2":
      if (region === "global") throw new Error("Level 2 repositories require a regional zone (americas, asia, australia)");
      return `azure-level2-${region}`;
    case "platform_ai_gateway":
      if (region === "global") throw new Error("AI Gateway repositories require a regional zone (americas, asia, australia)");
      return `azure-platform-ai-gateway-${region}`;
    case "level3": {
      if (region === "global") throw new Error("Level 3 workloads require a regional zone (americas, asia, australia)");
      if (!input.workloadKind) throw new Error("Level 3 workloads require workloadKind");
      if (!input.application) throw new Error("Level 3 workloads require an application name");
      const app = slugSchema.parse(normalizeToken(input.application));
      const locCode = getAzureLocationCode(input.azureLocation);
      const regionSuffix = locCode || region;
      return `azure-level3-${input.workloadKind}-${app}-${regionSuffix}`;
    }
    case "shared":
      throw new Error("Shared repositories use fixed names: azure-shared-avm-enterprise-modules or azure-shared-pipeline-templates");
  }
}

export function deriveStateKey(input: NamingSpecInput): string {
  const component = normalizeToken(input.component || "infrastructure");
  switch (input.level) {
    case "level0":
      return "level0/bootstrap/terraform.tfstate";
    case "level1":
      return "level1/governance/terraform.tfstate";
    case "level2":
      if (input.region === "global") throw new Error("Level 2 state key requires a regional zone");
      return `level2/${input.region}/network/terraform.tfstate`;
    case "platform_ai_gateway": {
      if (input.region === "global") throw new Error("AI Gateway state key requires a regional zone");
      const env = environmentCodeSchema.parse(input.environment || "prd");
      return `platform/ai-gateway/${input.region}/${env}/${component}.tfstate`;
    }
    case "level3": {
      if (input.region === "global") throw new Error("Level 3 state key requires a regional zone");
      if (!input.workloadKind) throw new Error("Level 3 state key requires workloadKind");
      if (!input.application) throw new Error("Level 3 state key requires application");
      if (!input.environment) throw new Error("Level 3 state key requires environment");
      const app = slugSchema.parse(normalizeToken(input.application));
      const env = environmentCodeSchema.parse(input.environment);
      return `level3/${input.workloadKind}/${app}/${input.region}/${env}/${component}.tfstate`;
    }
    case "shared":
      throw new Error("Shared template repositories do not own deployment Terraform state");
  }
}

export function derivePipelineName(input: NamingSpecInput): string {
  switch (input.level) {
    case "level0":
      return "PL-L0-BOOTSTRAP-GLOBAL-DEPLOY";
    case "level1":
      return "PL-L1-GOVERNANCE-GLOBAL-DEPLOY";
    case "level2":
      if (input.region === "global") throw new Error("Level 2 pipeline requires a regional zone");
      return `PL-L2-NETWORK-${upperToken(input.region)}-DEPLOY`;
    case "platform_ai_gateway":
      if (input.region === "global") throw new Error("AI Gateway pipeline requires a regional zone");
      return `PL-PLATFORM-AI-GATEWAY-${upperToken(input.region)}-DEPLOY`;
    case "level3": {
      if (input.region === "global" || !input.workloadKind || !input.application) {
        throw new Error("Level 3 pipeline requires workloadKind, application, and regional zone");
      }
      const app = upperToken(slugSchema.parse(normalizeToken(input.application)));
      return `PL-L3-${upperToken(input.workloadKind)}-${app}-${upperToken(input.region)}-DEPLOY`;
    }
    case "shared":
      return "PL-SHARED-TEMPLATES-VALIDATE";
  }
}

export function deriveVariableGroupName(input: NamingSpecInput): string {
  switch (input.level) {
    case "level0":
      return "VG-L0-BOOTSTRAP-GLOBAL";
    case "level1":
      return "VG-L1-GOVERNANCE-GLOBAL";
    case "level2":
      if (input.region === "global") throw new Error("Level 2 variable group requires a regional zone");
      return `VG-L2-NETWORK-${upperToken(input.region)}`;
    case "platform_ai_gateway": {
      if (input.region === "global") throw new Error("AI Gateway variable group requires a regional zone");
      const env = upperToken(environmentCodeSchema.parse(input.environment || "prd"));
      return `VG-PLATFORM-AI-GATEWAY-${upperToken(input.region)}-${env}`;
    }
    case "level3": {
      if (input.region === "global" || !input.workloadKind || !input.application || !input.environment) {
        throw new Error("Level 3 variable group requires workloadKind, application, region, and environment");
      }
      const app = upperToken(slugSchema.parse(normalizeToken(input.application)));
      const env = upperToken(environmentCodeSchema.parse(input.environment));
      return `VG-L3-${upperToken(input.workloadKind)}-${app}-${upperToken(input.region)}-${env}`;
    }
    case "shared":
      return "VG-SHARED-GLOBAL";
  }
}

export function deriveSecureFileName(input: NamingSpecInput): string {
  switch (input.level) {
    case "level0":
      return "SF-L0-BOOTSTRAP-GLOBAL";
    case "level1":
      return "SF-L1-GOVERNANCE-GLOBAL";
    case "level2":
      if (input.region === "global") throw new Error("Level 2 secure file requires a regional zone");
      return `SF-L2-NETWORK-${upperToken(input.region)}`;
    case "platform_ai_gateway": {
      if (input.region === "global") throw new Error("AI Gateway secure file requires a regional zone");
      const env = upperToken(environmentCodeSchema.parse(input.environment || "prd"));
      return `SF-PLATFORM-AI-GATEWAY-${upperToken(input.region)}-${env}`;
    }
    case "level3": {
      if (input.region === "global" || !input.workloadKind || !input.application || !input.environment) {
        throw new Error("Level 3 secure file requires workloadKind, application, region, and environment");
      }
      const app = upperToken(slugSchema.parse(normalizeToken(input.application)));
      const env = upperToken(environmentCodeSchema.parse(input.environment));
      return `SF-L3-${upperToken(input.workloadKind)}-${app}-${upperToken(input.region)}-${env}`;
    }
    case "shared":
      return "SF-SHARED-GLOBAL";
  }
}

export function deriveAllEnterpriseNames(input: NamingSpecInput): DerivedEnterpriseNames {
  return {
    repositoryName: deriveRepositoryName(input),
    pipelineName: derivePipelineName(input),
    variableGroupName: deriveVariableGroupName(input),
    secureFileName: deriveSecureFileName(input),
    stateKey: deriveStateKey(input)
  };
}

export function formatFeatureBranchName(params: {
  application: string;
  region: RegionalZone;
  environment: string;
  resourceSlug: string;
}): string {
  const app = slugSchema.parse(normalizeToken(params.application));
  const env = environmentCodeSchema.parse(params.environment);
  const resNorm = normalizeToken(params.resourceSlug).slice(0, 48).replace(/-+$/, "");
  if (resNorm.length < 2) {
    throw new Error("Resource slug must have at least 2 alphanumeric characters");
  }
  return `feature/${app}-${params.region}-${env}-${resNorm}`;
}

export function formatEnterprisePullRequestTitle(params: {
  level: Exclude<HierarchyLevel, "shared">;
  workloadKind?: Level3WorkloadKind;
  application?: string;
  region: EnterpriseRegion;
  environment?: string;
  summary: string;
}): string {
  const levelTag =
    params.level === "level0"
      ? "L0"
      : params.level === "level1"
        ? "L1"
        : params.level === "level2"
          ? "L2"
          : params.level === "platform_ai_gateway"
            ? "PLATFORM"
            : "L3";
  const workloadTag =
    params.level === "platform_ai_gateway"
      ? "AI-GATEWAY"
      : params.workloadKind
        ? upperToken(params.workloadKind)
        : levelTag === "L0"
          ? "BOOTSTRAP"
          : levelTag === "L1"
            ? "GOVERNANCE"
            : "NETWORK";

  const parts = [`[${levelTag}]`, `[${workloadTag}]`];
  if (params.application) parts.push(`[${upperToken(params.application)}]`);
  parts.push(`[${upperToken(params.region)}]`);
  if (params.environment) parts.push(`[${upperToken(params.environment)}]`);
  return `${parts.join("")} ${params.summary.trim()}`;
}

export function validateEnterpriseRepoName(repoName: string): boolean {
  if ((SHARED_REPOSITORIES as readonly string[]).includes(repoName)) return true;
  if (repoName === "azure-level0-bootstrap" || repoName === "azure-level1-governance") return true;
  if (/^azure-level2-(americas|asia|australia)$/.test(repoName)) return true;
  if (/^azure-platform-ai-gateway-(americas|asia|australia)$/.test(repoName)) return true;
  const locCodes = Object.values(AZURE_LOCATION_CODES).join("|");
  return new RegExp(
    `^azure-level3-(app|ai-agent|ai-ml|ai-rag)-[a-z0-9][a-z0-9-]*[a-z0-9]-(americas|asia|australia|${locCodes})$`
  ).test(repoName);
}

/**
 * Resolves the resource-specific file base name (never "main") used for
 * <base>.tfvars in Level 0-3 repos and <base>.tf in the shared AVM repo.
 */
export function resolveResourceFileBase(catalogKey: string, explicitBase?: string): string {
  const raw = (explicitBase || catalogKey).trim().toLowerCase();
  const snake = raw.replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  return !snake || snake === "main" ? "resource_module" : snake;
}

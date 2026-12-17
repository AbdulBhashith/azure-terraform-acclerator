import type { HierarchyLevel, Level3WorkloadKind, RegionalZone } from "./types.js";

export interface HclInspectionResult {
  modules: Array<{ file: string; name: string; source: string; version?: string }>;
  resources: Array<{ file: string; type: string; name: string }>;
  dataSources: Array<{ file: string; type: string; name: string }>;
  variables: Array<{ file: string; name: string }>;
  outputs: Array<{ file: string; name: string }>;
  localsKeys: Array<{ file: string; name: string }>;
  tfvarsKeys: Array<{ file: string; name: string }>;
  requiredProviders: string[];
  hasBackend: boolean;
  parseErrors: Array<{ file: string; summary: string; detail: string; line: number }>;
}

export interface HclConflictItem {
  file: string;
  key: string;
  existingHcl: string;
  proposedHcl: string;
}

export interface HclMergeResult {
  status: "merged" | "conflict" | "unsafe_parse";
  requiresManualReview: boolean;
  mergedFiles: Record<string, string>;
  conflicts: HclConflictItem[];
  addedKeys: string[];
  skippedDuplicateKeys: string[];
  updatedKeys: string[];
  fileSummaries: Array<{
    file: string;
    action: "created" | "updated" | "unchanged" | "conflict" | "unsafe_parse";
  }>;
  parseErrors: string[];
}

export interface ValidationReport {
  valid: boolean;
  hclSyntaxValid: boolean;
  terraformFmtOk: boolean;
  terraformValidateStatus: "passed" | "skipped_offline" | "failed";
  terraformValidateOutput: string;
  policyChecks: Array<{ rule: string; passed: boolean; message: string }>;
  secretScanPassed: boolean;
  secretFindings: Array<{ file: string; rule: string; line: number }>;
}

export interface TerraformGenerationPreview {
  changesetId: string;
  repositoryName: string;
  pipelineName: string;
  variableGroupName: string;
  stateKey: string;
  branchName: string | null;
  pullRequestTitle: string;
  mergeResult: HclMergeResult;
  existingFiles: Record<string, string>;
  referencedModuleSource?: string;
  referencedModuleFiles?: Record<string, string>;
  resourcesSummary?: Array<{
    catalogKey: string;
    resourceName: string;
    tfvarsPath: string;
  }>;
  validation: ValidationReport;
  inspectionBefore: HclInspectionResult;
}

export interface ResourceGroupBinding {
  mode: "create_new" | "use_existing";
  name: string;
}

export interface ResourceDependencyBindings {
  vnetName?: string;
  subnetName?: string;
  nsgName?: string;
  nicName?: string;
  publicIpName?: string;
  logAnalyticsName?: string;
}

export interface GenerateTerraformRequest {
  catalogKey: string;
  level: Exclude<HierarchyLevel, "shared">;
  workloadKind?: Level3WorkloadKind;
  application: string;
  region: RegionalZone;
  azureLocation: string;
  environment: string;
  costCenter: string;
  component?: string;
  sourceMode?: "official_avm" | "enterprise_wrapper";
  resourceGroup?: ResourceGroupBinding;
  dependencies?: ResourceDependencyBindings;
  properties: Record<string, unknown>;
  gitConnectionId?: string;
  repositoryName?: string;
  baseBranch?: string;
  existingFiles?: Record<string, string>;
  resolutionMode?: "safe_merge" | "apply_approved_updates";
  approvedBlockKeys?: string[];
}

export interface GenerateBatchResourceItem {
  catalogKey: string;
  properties: Record<string, unknown>;
  sourceMode?: "official_avm" | "enterprise_wrapper";
  resourceGroup?: ResourceGroupBinding;
  dependencies?: ResourceDependencyBindings;
}

export interface GenerateBatchTerraformRequest {
  resources: GenerateBatchResourceItem[];
  level: Exclude<HierarchyLevel, "shared">;
  workloadKind?: Level3WorkloadKind;
  application: string;
  region: RegionalZone;
  azureLocation: string;
  environment: string;
  costCenter: string;
  component?: string;
  resourceGroup?: ResourceGroupBinding;
  dependencies?: ResourceDependencyBindings;
  gitConnectionId?: string;
  repositoryName?: string;
  baseBranch?: string;
  existingFiles?: Record<string, string>;
  resolutionMode?: "safe_merge" | "apply_approved_updates";
  approvedBlockKeys?: string[];
}

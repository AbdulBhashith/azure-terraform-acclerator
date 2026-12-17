import yaml from "js-yaml";
import {
  deriveAllEnterpriseNames,
  type EnterpriseRegion,
  type HierarchyLevel,
  type Level3WorkloadKind
} from "@tfai/shared";

export interface PipelineYamlSpecInput {
  level: Exclude<HierarchyLevel, "shared">;
  region: EnterpriseRegion;
  workloadKind?: Level3WorkloadKind;
  application?: string;
  environments: string[];
  moduleStackPath?: string;
  serviceConnectionName?: string;
  adoProject?: string;
}

function defaultModuleStackPath(level: Exclude<HierarchyLevel, "shared">): string {
  switch (level) {
    case "level0":
      return "stacks/level0";
    case "level1":
      return "stacks/level1";
    case "level2":
      return "stacks/level2";
    case "platform_ai_gateway":
      return "stacks/ai-gateway";
    case "level3":
      return "stacks/level3";
  }
}

export function generateRepositoryAzurePipelineYaml(input: PipelineYamlSpecInput): {
  yamlContent: string;
  pipelineName: string;
  environmentMappings: Record<
    string,
    { variableGroupName: string; stateKey: string; approvalProtected: boolean }
  >;
} {
  const envs = input.environments.length > 0 ? input.environments : ["dev", "uat", "prd"];
  const baseNames = deriveAllEnterpriseNames({
    level: input.level,
    region: input.region,
    workloadKind: input.workloadKind,
    application: input.application,
    environment: envs[0]
  });

  const envMappings: Record<
    string,
    { variableGroupName: string; stateKey: string; approvalProtected: boolean }
  > = {};

  for (const env of envs) {
    const names = deriveAllEnterpriseNames({
      level: input.level,
      region: input.region,
      workloadKind: input.workloadKind,
      application: input.application,
      environment: env
    });
    envMappings[env] = {
      variableGroupName: names.variableGroupName,
      stateKey: names.stateKey,
      approvalProtected: env === "prd" || env === "uat"
    };
  }

  const serviceConn = input.serviceConnectionName || "SC-AZURE-PLATFORM-WIF";
  const sharedRepoRef = input.adoProject
    ? `${input.adoProject}/azure-shared-pipeline-templates`
    : "azure-shared-pipeline-templates";
  const sharedModulesRef = input.adoProject
    ? `${input.adoProject}/azure-shared-avm-enterprise-modules`
    : "azure-shared-avm-enterprise-modules";
  const moduleStackPath = input.moduleStackPath || defaultModuleStackPath(input.level);

  // Build explicit compile-time conditional stage invocation per approved environment
  const stageBlocks = envs.map((env) => {
    const map = envMappings[env];
    const gateEnv = env === "prd" ? "prd-approval-gate" : `${env}-environment`;
    return `  - \${{ if eq(parameters.env, '${env}') }}:
      - template: templates/terraform-deploy.yml@shared_templates
        parameters:
          env: ${env}
          variableGroupName: ${map.variableGroupName}
          stateKey: ${map.stateKey}
          moduleStackPath: ${moduleStackPath}
          serviceConnection: ${serviceConn}
          requireApproval: ${map.approvalProtected ? "true" : "false"}
          adoEnvironmentName: ${gateEnv}`;
  });

  const yamlContent = `# Managed by Enterprise Azure Terraform Automation Platform
# Pipeline Name: ${baseNames.pipelineName}
name: ${baseNames.pipelineName}-$(Date:yyyyMMdd)$(Rev:.r)

trigger: none

parameters:
  - name: env
    displayName: Environment
    type: string
    default: ${envs[0]}
    values:
${envs.map((e) => `      - ${e}`).join("\n")}

resources:
  repositories:
    - repository: shared_templates
      type: git
      name: ${sharedRepoRef}
      ref: refs/heads/main
    - repository: shared_modules
      type: git
      name: ${sharedModulesRef}
      ref: refs/heads/main

stages:
${stageBlocks.join("\n")}
`;

  // Validate parseability via js-yaml (excluding ADO compile-time ${{ }} keys cleanly via check)
  const sanitizedForYamlCheck = yamlContent.replace(/\$\{\{[^}]+\}\}/g, "ado_expr");
  yaml.load(sanitizedForYamlCheck);

  return {
    yamlContent,
    pipelineName: baseNames.pipelineName,
    environmentMappings: envMappings
  };
}

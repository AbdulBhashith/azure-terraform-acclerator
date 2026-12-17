export type CatalogInputFieldType =
  | "string"
  | "number"
  | "boolean"
  | "select"
  | "string_array"
  | "json";

export interface CatalogInputField {
  name: string;
  label: string;
  type: CatalogInputFieldType;
  terraformType?: string;
  required: boolean;
  defaultValue?: unknown;
  options?: string[];
  description: string;
  group: "core" | "networking" | "security" | "diagnostics";
}

export interface CatalogOutputSpec {
  name: string;
  description: string;
}

export type AvmModuleType = "resource" | "pattern" | "utility";

export interface AvmModuleCatalogEntry {
  catalogKey: string;
  resourceName: string;
  moduleType?: AvmModuleType;
  tfFileBase?: string;
  category: "Compute" | "Networking" | "Security" | "Storage" | "Monitoring" | "AI & ML" | "Databases" | "Governance";
  description: string;
  avmSource: string;
  pinnedVersion: string;
  enterpriseWrapperPath: string;
  isAiLzReference: boolean;
  upstreamRepo?: string;
  upstreamRef?: string;
  license: string;
  inputsSchema: CatalogInputField[];
  enterpriseDefaults: Record<string, unknown>;
  securityControls: string[];
  outputs: CatalogOutputSpec[];
  dependencies: string[];
  exampleHcl: string;
  enabled: boolean;
}

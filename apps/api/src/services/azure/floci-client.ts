import https from "node:https";

export interface FlociHealthResult {
  reachable: boolean;
  endpoint: string;
  uiUrl: string;
  version?: string;
  services?: Record<string, string>;
  resourceGroups: Array<{ id: string; name: string; location: string }>;
}

const DEFAULT_SUBSCRIPTION_ID = "00000000-0000-0000-0000-000000000001";
const insecureAgent = new https.Agent({ rejectUnauthorized: false });

async function flociRequest<T>(
  baseUrl: string,
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<{ status: number; data: T }> {
  const url = new URL(`${baseUrl.replace(/\/+$/, "")}${path}`);
  const bodyStr = init?.body !== undefined ? JSON.stringify(init.body) : undefined;

  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: init?.method ?? "GET",
        agent: url.protocol === "https:" ? insecureAgent : undefined,
        timeout: 4000,
        headers: {
          Accept: "application/json",
          ...(bodyStr ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bodyStr) } : {})
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c as Buffer));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          try {
            resolve({ status: res.statusCode ?? 500, data: (text ? JSON.parse(text) : {}) as T });
          } catch {
            resolve({ status: res.statusCode ?? 500, data: text as unknown as T });
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Floci request timed out")));
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

export async function getFlociStatus(
  endpoint = process.env.FLOCI_AZ_ENDPOINT || "https://localhost:4577",
  uiUrl = process.env.FLOCI_UI_URL || "http://localhost:4500"
): Promise<FlociHealthResult> {
  try {
    const health = await flociRequest<{ status?: string; version?: string; services?: Record<string, string> }>(
      endpoint,
      "/health"
    );
    if (health.status !== 200 || health.data?.status !== "UP") {
      return { reachable: false, endpoint, uiUrl, resourceGroups: [] };
    }
    const rgs = await flociRequest<{ value?: Array<{ id: string; name: string; location: string }> }>(
      endpoint,
      `/subscriptions/${DEFAULT_SUBSCRIPTION_ID}/resourcegroups?api-version=2021-04-01`
    );
    return {
      reachable: true,
      endpoint,
      uiUrl,
      version: health.data.version,
      services: health.data.services,
      resourceGroups: rgs.data?.value ?? []
    };
  } catch {
    return { reachable: false, endpoint, uiUrl, resourceGroups: [] };
  }
}

export async function ensureFlociResourceGroup(params: {
  resourceGroupName: string;
  location: string;
  tags?: Record<string, string>;
  endpoint?: string;
}): Promise<{ id: string; name: string; location: string }> {
  const endpoint = params.endpoint || process.env.FLOCI_AZ_ENDPOINT || "https://localhost:4577";
  const path = `/subscriptions/${DEFAULT_SUBSCRIPTION_ID}/resourcegroups/${encodeURIComponent(
    params.resourceGroupName
  )}?api-version=2021-04-01`;

  const res = await flociRequest<{ id?: string; name?: string; location?: string }>(endpoint, path, {
    method: "PUT",
    body: {
      location: params.location,
      tags: {
        managed_by: "tfai-local-floci",
        ...(params.tags ?? {})
      }
    }
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`Floci Resource Group provisioning failed (${res.status})`);
  }
  return {
    id:
      res.data.id ??
      `/subscriptions/${DEFAULT_SUBSCRIPTION_ID}/resourceGroups/${params.resourceGroupName}`,
    name: res.data.name ?? params.resourceGroupName,
    location: res.data.location ?? params.location
  };
}

function mapCatalogKeyToFlociArmPath(
  catalogKey: string,
  resourceName: string
): { providerPath: string; apiVersion: string; properties: Record<string, unknown> } {
  const k = catalogKey.toLowerCase();
  if (k.includes("aks") || k.includes("managedcluster")) {
    return {
      providerPath: `Microsoft.ContainerService/managedClusters/${resourceName}`,
      apiVersion: "2024-01-01",
      properties: { dnsPrefix: resourceName, agentPoolProfiles: [{ name: "system", count: 3, vmSize: "Standard_D4s_v5" }] }
    };
  }
  if (k.includes("storage")) {
    return {
      providerPath: `Microsoft.Storage/storageAccounts/${resourceName.replace(/[^a-z0-9]/g, "").slice(0, 22)}`,
      apiVersion: "2023-01-01",
      properties: { sku: { name: "Standard_ZRS" }, kind: "StorageV2" }
    };
  }
  if (k.includes("keyvault") || k.includes("key-vault")) {
    return {
      providerPath: `Microsoft.KeyVault/vaults/${resourceName.slice(0, 24)}`,
      apiVersion: "2023-07-01",
      properties: { tenantId: "00000000-0000-0000-0000-000000000002", sku: { family: "A", name: "standard" } }
    };
  }
  if (k.includes("virtualnetwork") || k === "vnet") {
    return {
      providerPath: `Microsoft.Network/virtualNetworks/${resourceName}`,
      apiVersion: "2023-09-01",
      properties: { addressSpace: { addressPrefixes: ["10.20.0.0/16"] } }
    };
  }
  if (k.includes("networksecuritygroup") || k.includes("nsg")) {
    return {
      providerPath: `Microsoft.Network/networkSecurityGroups/${resourceName}`,
      apiVersion: "2023-09-01",
      properties: { securityRules: [] }
    };
  }
  if (k.includes("publicip")) {
    return {
      providerPath: `Microsoft.Network/publicIPAddresses/${resourceName}`,
      apiVersion: "2023-09-01",
      properties: { publicIPAllocationMethod: "Static", sku: { name: "Standard" } }
    };
  }
  if (k.includes("virtualmachinescaleset") || k.includes("vmss")) {
    return {
      providerPath: `Microsoft.Compute/virtualMachineScaleSets/${resourceName}`,
      apiVersion: "2023-09-01",
      properties: { sku: { name: "Standard_D4s_v5", capacity: 2 } }
    };
  }
  if (k.includes("virtualmachine") || k === "virtual-machines") {
    return {
      providerPath: `Microsoft.Compute/virtualMachines/${resourceName}`,
      apiVersion: "2023-09-01",
      properties: { hardwareProfile: { vmSize: "Standard_D4s_v5" } }
    };
  }
  return {
    providerPath: `Microsoft.Resources/deployments/${resourceName}`,
    apiVersion: "2021-04-01",
    properties: { mode: "Incremental", template: {} }
  };
}

export async function deployResourceToFloci(params: {
  resourceGroupName: string;
  location: string;
  catalogKey: string;
  resourceName: string;
  endpoint?: string;
}): Promise<{ armId: string; statusCode: number }> {
  const endpoint = params.endpoint || process.env.FLOCI_AZ_ENDPOINT || "https://localhost:4577";
  const mapped = mapCatalogKeyToFlociArmPath(params.catalogKey, params.resourceName);
  const path = `/subscriptions/${DEFAULT_SUBSCRIPTION_ID}/resourcegroups/${encodeURIComponent(
    params.resourceGroupName
  )}/providers/${mapped.providerPath}?api-version=${mapped.apiVersion}`;

  const res = await flociRequest<{ id?: string }>(endpoint, path, {
    method: "PUT",
    body: {
      location: params.location,
      properties: mapped.properties,
      tags: { catalogKey: params.catalogKey, deployedBy: "tfai-pipeline-floci-test" }
    }
  });
  return {
    armId:
      res.data?.id ??
      `/subscriptions/${DEFAULT_SUBSCRIPTION_ID}/resourceGroups/${params.resourceGroupName}/providers/${mapped.providerPath}`,
    statusCode: res.status
  };
}

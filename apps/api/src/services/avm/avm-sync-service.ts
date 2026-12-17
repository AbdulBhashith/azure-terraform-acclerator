import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import {
  resolveResourceFileBase,
  type AvmModuleCatalogEntry,
  type AvmModuleType,
  type CatalogInputField
} from "@tfai/shared";
import type { AppDb } from "../../db/database.js";
import { avmModules } from "../../db/schema.js";
import { listCatalogModules, mergeWithOfficialInputs, resolveRepoRoot } from "../catalog/catalog-service.js";

export interface OfficialAvmSnapshotItem {
  moduleType: AvmModuleType;
  moduleName: string;
  displayName: string;
  providerNamespace: string;
  resourceType: string;
  description: string;
  repoUrl: string;
  registryReference: string;
  avmSource: string;
  pinnedVersion: string;
}

interface OfficialAvmSnapshotFile {
  syncedAt: string;
  count: number;
  modules: OfficialAvmSnapshotItem[];
}

function parseCsv(text: string): Array<Record<string, string>> {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = !inQ;
        }
      } else if (ch === "," && !inQ) {
        out.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = vals[idx] || "";
    });
    return row;
  });
}

function mapNamespaceToCategory(
  moduleType: AvmModuleType,
  namespace: string,
  moduleName: string
): AvmModuleCatalogEntry["category"] {
  const ns = namespace.toLowerCase();
  const n = moduleName.toLowerCase();
  if (moduleType === "utility") return "Governance";
  if (
    ns.includes("cognitiveservices") ||
    ns.includes("search") ||
    ns.includes("machinelearning") ||
    n.includes("aiml") ||
    n.includes("ai-")
  ) {
    return "AI & ML";
  }
  if (
    ns.includes("compute") ||
    ns.includes("containerservice") ||
    ns.includes("app") ||
    ns.includes("web") ||
    ns.includes("containerregistry")
  ) {
    return "Compute";
  }
  if (ns.includes("network") || ns.includes("apimanagement") || ns.includes("cdn")) {
    return "Networking";
  }
  if (ns.includes("keyvault") || ns.includes("managedidentity") || ns.includes("authorization")) {
    return "Security";
  }
  if (ns.includes("storage")) return "Storage";
  if (ns.includes("sql") || ns.includes("postgres") || ns.includes("documentdb") || ns.includes("cache")) {
    return "Databases";
  }
  if (ns.includes("operationalinsights") || ns.includes("insights") || ns.includes("monitor")) {
    return "Monitoring";
  }
  return "Governance";
}

function inferCuratedFileBase(moduleName: string): string {
  const aliasMap: Record<string, string> = {
    "avm-res-compute-virtualmachine": "virtual_machines",
    "avm-res-storage-storageaccount": "storage_account",
    "avm-res-containerservice-managedcluster": "aks",
    "avm-res-keyvault-vault": "key_vault",
    "avm-res-network-virtualnetwork": "vnet",
    "avm-res-containerregistry-registry": "acr",
    "avm-res-operationalinsights-workspace": "log_analytics",
    "avm-res-cognitiveservices-account": "cognitive_foundry",
    "avm-res-search-searchservice": "ai_search",
    "avm-res-machinelearningservices-workspace": "azure_ml",
    "avm-res-apimanagement-service": "apim_gateway",
    "avm-res-app-containerapp": "container_app",
    "avm-res-app-managedenvironment": "container_app_env",
    "avm-res-documentdb-databaseaccount": "cosmosdb",
    "avm-res-dbforpostgresql-flexibleserver": "postgresql_flexible"
  };
  if (aliasMap[moduleName]) return aliasMap[moduleName];
  return resolveResourceFileBase(moduleName);
}

export function loadBundledAvmSnapshot(): OfficialAvmSnapshotFile {
  const root = resolveRepoRoot();
  const snapPath = path.join(root, "catalog", "avm-modules", "official-avm-snapshot.json");
  if (!fs.existsSync(snapPath)) {
    return { syncedAt: new Date().toISOString(), count: 0, modules: [] };
  }
  return JSON.parse(fs.readFileSync(snapPath, "utf8")) as OfficialAvmSnapshotFile;
}

export async function fetchLiveOfficialAvmIndexes(): Promise<OfficialAvmSnapshotItem[]> {
  const sources: Array<{ type: AvmModuleType; url: string }> = [
    {
      type: "resource",
      url: "https://raw.githubusercontent.com/Azure/Azure-Verified-Modules/main/docs/static/module-indexes/TerraformResourceModules.csv"
    },
    {
      type: "pattern",
      url: "https://raw.githubusercontent.com/Azure/Azure-Verified-Modules/main/docs/static/module-indexes/TerraformPatternModules.csv"
    },
    {
      type: "utility",
      url: "https://raw.githubusercontent.com/Azure/Azure-Verified-Modules/main/docs/static/module-indexes/TerraformUtilityModules.csv"
    }
  ];

  const snap = loadBundledAvmSnapshot();
  const snapByModule = new Map(snap.modules.map((m) => [m.moduleName, m]));
  const out: OfficialAvmSnapshotItem[] = [];

  for (const s of sources) {
    const res = await fetch(s.url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`Failed to fetch AVM index ${s.url}: ${res.status}`);
    const csv = await res.text();
    const rows = parseCsv(csv).filter((r) => r.ModuleStatus === "Available");
    for (const r of rows) {
      const repoMatch = (r.RepoURL || "").match(/terraform-(azurerm|azure|azapi)-/i);
      const prov = repoMatch ? repoMatch[1].toLowerCase() : "azurerm";
      const prev = snapByModule.get(r.ModuleName);
      out.push({
        moduleType: s.type,
        moduleName: r.ModuleName,
        displayName: r.ModuleDisplayName || r.ModuleName,
        providerNamespace: r.ProviderNamespace || (s.type === "pattern" ? "Pattern" : "Utility"),
        resourceType: r.ResourceType || "",
        description: r.Description || r.ModuleDisplayName || r.ModuleName,
        repoUrl: r.RepoURL,
        registryReference: r.PublicRegistryReference,
        avmSource: prev?.avmSource ?? `Azure/${r.ModuleName}/${prov}`,
        pinnedVersion: prev?.pinnedVersion ?? "0.1.0"
      });
    }
  }
  return out;
}

export async function syncOfficialAvmToDatabase(
  db: AppDb,
  options: { refreshFromUpstream?: boolean } = {}
): Promise<{
  syncedCount: number;
  resourcesCount: number;
  patternsCount: number;
  utilitiesCount: number;
  source: "upstream_live" | "snapshot_fallback";
}> {
  let sourceUsed: "upstream_live" | "snapshot_fallback" = "snapshot_fallback";
  let items = loadBundledAvmSnapshot().modules;

  if (options.refreshFromUpstream) {
    try {
      items = await fetchLiveOfficialAvmIndexes();
      sourceUsed = "upstream_live";
    } catch {
      sourceUsed = "snapshot_fallback";
    }
  }

  const existing = await db.select().from(avmModules);
  const existingBySource = new Map(existing.map((e) => [e.avmSource.toLowerCase(), e]));
  const existingByKey = new Map(existing.map((e) => [e.catalogKey, e]));

  let synced = 0;
  const now = new Date().toISOString();

  for (const item of items) {
    const bySrc = existingBySource.get(item.avmSource.toLowerCase());
    const byKey = existingByKey.get(item.moduleName);
    const existingRow = bySrc ?? byKey;
    if (existingRow) {
      // Enrich legacy placeholder-only synced rows with full Terraform Registry inputs cleanly
      try {
        const parsedSchema = JSON.parse(existingRow.inputsSchemaJson) as {
          fields?: CatalogInputField[];
        };
        if ((parsedSchema.fields?.length ?? 0) <= 3) {
          const enriched = mergeWithOfficialInputs(parsedSchema.fields ?? [], item.avmSource);
          if (enriched.length > (parsedSchema.fields?.length ?? 0)) {
            await db
              .update(avmModules)
              .set({
                inputsSchemaJson: JSON.stringify({ ...parsedSchema, fields: enriched }),
                updatedAt: now
              })
              .where(eq(avmModules.id, existingRow.id));
            synced++;
          }
        }
      } catch {
        // Ignore malformed legacy metadata
      }
      continue;
    }

    const category = mapNamespaceToCategory(
      item.moduleType,
      item.providerNamespace,
      item.moduleName
    );
    const fileBase = inferCuratedFileBase(item.moduleName);
    const folderType =
      item.moduleType === "pattern"
        ? "patterns"
        : item.moduleType === "utility"
          ? "utilities"
          : "resources";

    const baselineFields: CatalogInputField[] =
      item.moduleType === "utility"
        ? [
            {
              name: "input_tags",
              label: "Tags Map (Optional)",
              type: "string",
              required: false,
              defaultValue: "",
              description: "Metadata label passed to utility module.",
              group: "core"
            }
          ]
        : [
            {
              name: "enable_telemetry",
              label: "AVM Telemetry",
              type: "boolean",
              required: true,
              defaultValue: true,
              description: "Enable Microsoft AVM deployment attribution telemetry.",
              group: "diagnostics"
            },
            {
              name: "public_network_access_enabled",
              label: "Public Network Access",
              type: "boolean",
              required: true,
              defaultValue: false,
              description: "Disabled by default per enterprise zero-trust policy.",
              group: "networking"
            }
          ];

    await db.insert(avmModules).values({
      id: crypto.randomUUID(),
      catalogKey: item.moduleName,
      resourceName: item.displayName,
      category,
      avmSource: item.avmSource,
      pinnedVersion: item.pinnedVersion,
      enterpriseWrapperPath: `${folderType}/${item.moduleName}/${fileBase}.tf`,
      isAiLzReference: category === "AI & ML",
      upstreamRepo: item.repoUrl,
      upstreamRef: item.pinnedVersion,
      license: "MIT",
      inputsSchemaJson: JSON.stringify({
        moduleType: item.moduleType,
        tfFileBase: fileBase,
        description: item.description,
        exampleHcl: `module "${fileBase}" {\n  source  = "${item.avmSource}"\n  version = "${item.pinnedVersion}"\n}`,
        fields: mergeWithOfficialInputs(baselineFields, item.avmSource)
      }),
      enterpriseDefaultsJson: JSON.stringify({ enable_telemetry: true }),
      securityControlsJson: JSON.stringify([
        "Pinned official Microsoft AVM version",
        "Private-first & managed identity aligned"
      ]),
      outputsJson: JSON.stringify([
        { name: `${fileBase}_resource_id`, description: `${item.displayName} ARM resource ID` }
      ]),
      dependenciesJson: JSON.stringify(["vnet", "log-analytics"]),
      enabled: true,
      updatedAt: now
    });
    synced++;
  }

  const allModules = await listCatalogModules(db);
  return {
    syncedCount: allModules.length,
    resourcesCount: allModules.filter((m) => (m.moduleType ?? "resource") === "resource").length,
    patternsCount: allModules.filter((m) => m.moduleType === "pattern").length,
    utilitiesCount: allModules.filter((m) => m.moduleType === "utility").length,
    source: sourceUsed
  };
}

export function buildSharedModuleFolder(entry: AvmModuleCatalogEntry): string {
  const folderGroup =
    entry.moduleType === "pattern"
      ? "patterns"
      : entry.moduleType === "utility"
        ? "utilities"
        : "resources";
  const slug = entry.avmSource.split("/")[1] || entry.catalogKey;
  return `${folderGroup}/${slug}`;
}

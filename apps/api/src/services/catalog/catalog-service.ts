import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import yaml from "js-yaml";
import { z } from "zod";
import type { AvmModuleCatalogEntry, CatalogInputField } from "@tfai/shared";
import type { AppDb } from "../../db/database.js";
import { avmModules } from "../../db/schema.js";

export const catalogModuleInputSchema = z.object({
  catalogKey: z.string().trim().min(2).regex(/^[a-z0-9-]+$/),
  resourceName: z.string().trim().min(2),
  moduleType: z.enum(["resource", "pattern", "utility"]).default("resource"),
  tfFileBase: z.string().trim().optional(),
  category: z.enum([
    "Compute",
    "Networking",
    "Security",
    "Storage",
    "Monitoring",
    "AI & ML",
    "Databases",
    "Governance"
  ]),
  description: z.string().trim().min(5),
  avmSource: z.string().trim().min(5),
  pinnedVersion: z.string().trim().min(1),
  enterpriseWrapperPath: z.string().trim().min(3),
  isAiLzReference: z.boolean().default(false),
  upstreamRepo: z.string().optional(),
  upstreamRef: z.string().optional(),
  license: z.string().default("MIT"),
  inputsSchema: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      type: z.enum(["string", "number", "boolean", "select", "string_array", "json"]),
      terraformType: z.string().optional(),
      required: z.boolean(),
      defaultValue: z.unknown().optional(),
      options: z.array(z.string()).optional(),
      description: z.string(),
      group: z.enum(["core", "networking", "security", "diagnostics"])
    })
  ),
  enterpriseDefaults: z.record(z.string(), z.unknown()).default({}),
  securityControls: z.array(z.string()).default([]),
  outputs: z.array(z.object({ name: z.string(), description: z.string() })).default([]),
  dependencies: z.array(z.string()).default([]),
  exampleHcl: z.string().default("")
});

let cachedOfficialInputs: Record<
  string,
  { avmSource: string; version: string; inputs: CatalogInputField[] }
> | null = null;

export function loadOfficialAvmInputsCache(): Record<
  string,
  { avmSource: string; version: string; inputs: CatalogInputField[] }
> {
  if (cachedOfficialInputs) return cachedOfficialInputs;
  const root = resolveRepoRoot();
  const inputsPath = path.join(root, "catalog", "avm-modules", "official-avm-inputs.json");
  if (!fs.existsSync(inputsPath)) {
    cachedOfficialInputs = {};
    return cachedOfficialInputs;
  }
  const parsed = JSON.parse(fs.readFileSync(inputsPath, "utf8")) as {
    modules?: Record<string, { avmSource: string; version: string; inputs: CatalogInputField[] }>;
  };
  cachedOfficialInputs = parsed.modules ?? {};
  return cachedOfficialInputs;
}

export function mergeWithOfficialInputs(
  curatedFields: CatalogInputField[],
  avmSource: string
): CatalogInputField[] {
  const officialEntry = loadOfficialAvmInputsCache()[avmSource.toLowerCase()];
  if (!officialEntry || !Array.isArray(officialEntry.inputs) || officialEntry.inputs.length === 0) {
    return curatedFields;
  }
  const officialByName = new Map(
    officialEntry.inputs.map((f) => [f.name.toLowerCase(), f])
  );
  const merged: CatalogInputField[] = curatedFields.map((cf) => {
    const off = officialByName.get(cf.name.toLowerCase());
    return {
      ...cf,
      terraformType: cf.terraformType ?? off?.terraformType
    };
  });
  const seen = new Set(merged.map((f) => f.name.toLowerCase()));
  for (const off of officialEntry.inputs) {
    const key = off.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(off);
  }
  return merged;
}

export function resolveRepoRoot(): string {
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), "../.."),
    path.resolve(process.cwd(), "..")
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "catalog", "avm-modules"))) {
      return c;
    }
  }
  return process.cwd();
}

export function loadEnterpriseGuardrails(): Record<string, unknown> {
  const root = resolveRepoRoot();
  const file = path.join(root, "catalog", "enterprise-policies", "guardrails.yaml");
  if (!fs.existsSync(file)) return {};
  return (yaml.load(fs.readFileSync(file, "utf8")) as Record<string, unknown>) ?? {};
}

export async function syncCatalogFromDisk(db: AppDb): Promise<number> {
  const root = resolveRepoRoot();
  const dir = path.join(root, "catalog", "avm-modules");
  if (!fs.existsSync(dir)) return 0;

  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"));
  let synced = 0;
  const now = new Date().toISOString();

  for (const file of files) {
    const raw = yaml.load(fs.readFileSync(path.join(dir, file), "utf8"));
    const parsed = catalogModuleInputSchema.parse(raw);
    const existing = await db
      .select({ id: avmModules.id })
      .from(avmModules)
      .where(eq(avmModules.catalogKey, parsed.catalogKey))
      .get();

    const record = {
      resourceName: parsed.resourceName,
      category: parsed.category,
      avmSource: parsed.avmSource,
      pinnedVersion: parsed.pinnedVersion,
      enterpriseWrapperPath: parsed.enterpriseWrapperPath,
      isAiLzReference: parsed.isAiLzReference,
      upstreamRepo: parsed.upstreamRepo ?? null,
      upstreamRef: parsed.upstreamRef ?? null,
      license: parsed.license,
      inputsSchemaJson: JSON.stringify({
        moduleType: parsed.moduleType,
        tfFileBase: parsed.tfFileBase,
        description: parsed.description,
        exampleHcl: parsed.exampleHcl,
        fields: mergeWithOfficialInputs(parsed.inputsSchema, parsed.avmSource)
      }),
      enterpriseDefaultsJson: JSON.stringify(parsed.enterpriseDefaults),
      securityControlsJson: JSON.stringify(parsed.securityControls),
      outputsJson: JSON.stringify(parsed.outputs),
      dependenciesJson: JSON.stringify(parsed.dependencies),
      enabled: true,
      updatedAt: now
    };

    if (existing) {
      await db.update(avmModules).set(record).where(eq(avmModules.id, existing.id));
    } else {
      await db.insert(avmModules).values({
        id: crypto.randomUUID(),
        catalogKey: parsed.catalogKey,
        ...record
      });
    }
    synced++;
  }

  // Enrich any existing synced snapshot rows in SQLite that only hold baseline placeholder fields
  const allRows = await db.select().from(avmModules);
  for (const r of allRows) {
    try {
      const meta = JSON.parse(r.inputsSchemaJson) as { fields?: CatalogInputField[] };
      if ((meta.fields?.length ?? 0) <= 3) {
        const enriched = mergeWithOfficialInputs(meta.fields ?? [], r.avmSource);
        if (enriched.length > (meta.fields?.length ?? 0)) {
          await db
            .update(avmModules)
            .set({ inputsSchemaJson: JSON.stringify({ ...meta, fields: enriched }), updatedAt: now })
            .where(eq(avmModules.id, r.id));
        }
      }
    } catch {
      // ignore
    }
  }

  return synced;
}

function mapRowToEntry(row: typeof avmModules.$inferSelect): AvmModuleCatalogEntry {
  const schemaMeta = JSON.parse(row.inputsSchemaJson) as {
    moduleType?: "resource" | "pattern" | "utility";
    tfFileBase?: string;
    description?: string;
    exampleHcl?: string;
    fields: AvmModuleCatalogEntry["inputsSchema"];
  };
  const inferredType =
    schemaMeta.moduleType ??
    (row.avmSource.includes("avm-ptn-")
      ? "pattern"
      : row.avmSource.includes("avm-utl-")
        ? "utility"
        : "resource");
  return {
    catalogKey: row.catalogKey,
    resourceName: row.resourceName,
    moduleType: inferredType,
    tfFileBase: schemaMeta.tfFileBase,
    category: row.category as AvmModuleCatalogEntry["category"],
    description: schemaMeta.description ?? "",
    avmSource: row.avmSource,
    pinnedVersion: row.pinnedVersion,
    enterpriseWrapperPath: row.enterpriseWrapperPath,
    isAiLzReference: Boolean(row.isAiLzReference),
    upstreamRepo: row.upstreamRepo ?? undefined,
    upstreamRef: row.upstreamRef ?? undefined,
    license: row.license,
    inputsSchema: schemaMeta.fields ?? [],
    enterpriseDefaults: JSON.parse(row.enterpriseDefaultsJson) as Record<string, unknown>,
    securityControls: JSON.parse(row.securityControlsJson) as string[],
    outputs: JSON.parse(row.outputsJson) as AvmModuleCatalogEntry["outputs"],
    dependencies: JSON.parse(row.dependenciesJson) as string[],
    exampleHcl: schemaMeta.exampleHcl ?? "",
    enabled: Boolean(row.enabled)
  };
}

export async function listCatalogModules(
  db: AppDb,
  filters?: { category?: string; search?: string }
): Promise<AvmModuleCatalogEntry[]> {
  const rows = await db.select().from(avmModules);
  let entries = rows.map(mapRowToEntry).filter((m) => m.enabled);
  if (filters?.category && filters.category !== "All") {
    entries = entries.filter((m) => m.category === filters.category);
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    entries = entries.filter(
      (m) =>
        m.resourceName.toLowerCase().includes(q) ||
        m.catalogKey.toLowerCase().includes(q) ||
        m.avmSource.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    );
  }
  return entries.sort((a, b) => a.category.localeCompare(b.category) || a.resourceName.localeCompare(b.resourceName));
}

export async function getCatalogModuleByKey(
  db: AppDb,
  catalogKey: string
): Promise<AvmModuleCatalogEntry | null> {
  const row = await db
    .select()
    .from(avmModules)
    .where(eq(avmModules.catalogKey, catalogKey))
    .get();
  return row ? mapRowToEntry(row) : null;
}

export async function registerCatalogModule(
  db: AppDb,
  rawPayload: unknown
): Promise<AvmModuleCatalogEntry> {
  const parsed = catalogModuleInputSchema.parse(rawPayload);
  const existing = await db
    .select({ id: avmModules.id })
    .from(avmModules)
    .where(eq(avmModules.catalogKey, parsed.catalogKey))
    .get();
  const now = new Date().toISOString();
  const record = {
    resourceName: parsed.resourceName,
    category: parsed.category,
    avmSource: parsed.avmSource,
    pinnedVersion: parsed.pinnedVersion,
    enterpriseWrapperPath: parsed.enterpriseWrapperPath,
    isAiLzReference: parsed.isAiLzReference,
    upstreamRepo: parsed.upstreamRepo ?? null,
    upstreamRef: parsed.upstreamRef ?? null,
    license: parsed.license,
    inputsSchemaJson: JSON.stringify({
      moduleType: parsed.moduleType,
      tfFileBase: parsed.tfFileBase,
      description: parsed.description,
      exampleHcl: parsed.exampleHcl,
      fields: parsed.inputsSchema
    }),
    enterpriseDefaultsJson: JSON.stringify(parsed.enterpriseDefaults),
    securityControlsJson: JSON.stringify(parsed.securityControls),
    outputsJson: JSON.stringify(parsed.outputs),
    dependenciesJson: JSON.stringify(parsed.dependencies),
    enabled: true,
    updatedAt: now
  };
  if (existing) {
    await db.update(avmModules).set(record).where(eq(avmModules.id, existing.id));
  } else {
    await db.insert(avmModules).values({
      id: crypto.randomUUID(),
      catalogKey: parsed.catalogKey,
      ...record
    });
  }
  return (await getCatalogModuleByKey(db, parsed.catalogKey))!;
}

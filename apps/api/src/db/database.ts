import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { drizzle as drizzleSqliteProxy, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { AppConfig } from "../config/env.js";
import * as sqliteSchema from "./schema.js";
import * as pgSchema from "./schema.pg.js";

export type AppDb = SqliteRemoteDatabase<typeof sqliteSchema>;

export interface DatabaseContext {
  dialect: "sqlite" | "postgres";
  db: AppDb;
  pgDb?: NodePgDatabase<typeof pgSchema>;
  close: () => Promise<void>;
}

const SQLITE_DDL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'developer',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  details_json TEXT NOT NULL,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS git_connections (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  auth_method TEXT NOT NULL,
  organization TEXT NOT NULL,
  project TEXT,
  base_url TEXT NOT NULL,
  encrypted_token_payload TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected',
  last_validated_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS azure_connections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  subscription_name TEXT NOT NULL,
  auth_mode TEXT NOT NULL,
  service_connection_name TEXT,
  backend_resource_group TEXT,
  backend_storage_account TEXT,
  backend_container_name TEXT,
  status TEXT NOT NULL DEFAULT 'unverified',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS environments (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  is_locked_approval INTEGER NOT NULL DEFAULT 0,
  protected_branch_only INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS landing_zone_repositories (
  id TEXT PRIMARY KEY,
  git_connection_id TEXT NOT NULL,
  hierarchy_level TEXT NOT NULL,
  workload_kind TEXT,
  repo_name TEXT NOT NULL UNIQUE,
  remote_repo_id TEXT,
  default_branch TEXT NOT NULL DEFAULT 'main',
  region TEXT NOT NULL,
  pipeline_name TEXT,
  initialized_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS avm_modules (
  id TEXT PRIMARY KEY,
  catalog_key TEXT NOT NULL UNIQUE,
  resource_name TEXT NOT NULL,
  category TEXT NOT NULL,
  avm_source TEXT NOT NULL,
  pinned_version TEXT NOT NULL,
  enterprise_wrapper_path TEXT NOT NULL,
  is_ai_lz_reference INTEGER NOT NULL DEFAULT 0,
  upstream_repo TEXT,
  upstream_ref TEXT,
  license TEXT NOT NULL DEFAULT 'MIT',
  inputs_schema_json TEXT NOT NULL,
  enterprise_defaults_json TEXT NOT NULL,
  security_controls_json TEXT NOT NULL,
  outputs_json TEXT NOT NULL,
  dependencies_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workloads (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL,
  name TEXT NOT NULL,
  workload_type TEXT NOT NULL,
  region TEXT NOT NULL,
  ai_gateway_repo_id TEXT,
  failover_gateway_repo_id TEXT,
  architecture_pattern TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workload_environments (
  id TEXT PRIMARY KEY,
  workload_id TEXT NOT NULL,
  environment_code TEXT NOT NULL,
  azure_connection_id TEXT,
  variable_group_name TEXT NOT NULL,
  secure_file_name TEXT,
  state_key TEXT NOT NULL,
  folder_created INTEGER NOT NULL DEFAULT 0,
  last_validated_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS generated_changesets (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL,
  workload_id TEXT,
  environment_code TEXT,
  resource_catalog_key TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  commit_strategy TEXT NOT NULL,
  diff_summary_json TEXT NOT NULL,
  validation_report_json TEXT NOT NULL,
  rollback_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pull_requests (
  id TEXT PRIMARY KEY,
  changeset_id TEXT NOT NULL,
  repository_id TEXT NOT NULL,
  provider_pr_id TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  source_branch TEXT NOT NULL,
  target_branch TEXT NOT NULL,
  pr_url TEXT NOT NULL,
  status TEXT NOT NULL,
  last_synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  workload_env_id TEXT NOT NULL,
  pull_request_id TEXT,
  pipeline_name TEXT NOT NULL,
  provider_run_id TEXT,
  run_url TEXT,
  environment_code TEXT NOT NULL,
  state_key TEXT NOT NULL,
  status TEXT NOT NULL,
  plan_summary_json TEXT,
  triggered_by TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS bootstrap_runs (
  id TEXT PRIMARY KEY,
  azure_connection_id TEXT,
  git_connection_id TEXT,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  logs_json TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS ai_provider_configs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  endpoint TEXT,
  encrypted_api_key TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_state (
  id TEXT PRIMARY KEY,
  git_connected INTEGER NOT NULL DEFAULT 0,
  subscription_configured INTEGER NOT NULL DEFAULT 0,
  avm_synced INTEGER NOT NULL DEFAULT 0,
  level0_completed_at TEXT,
  level1_completed_at TEXT,
  level2_completed_at TEXT,
  level3_completed_at TEXT,
  selected_level2_regions_json TEXT NOT NULL DEFAULT '["asia"]',
  updated_at TEXT NOT NULL
);
`;

function bindSqliteParams(params: unknown[]): SQLInputValue[] {
  return params.map((p) => {
    if (typeof p === "boolean") return p ? 1 : 0;
    if (p === undefined) return null;
    return p as SQLInputValue;
  });
}

export async function initializeDatabase(config: AppConfig): Promise<DatabaseContext> {
  if (config.DB_DIALECT === "postgres") {
    if (!config.DATABASE_URL) {
      throw new Error("DATABASE_URL is required when DB_DIALECT=postgres");
    }
    const pool = new Pool({ connectionString: config.DATABASE_URL });
    // Ensure schema tables exist using PostgreSQL-compatible DDL
    await pool.query(
      SQLITE_DDL.replace(/\bINTEGER NOT NULL DEFAULT 0\b/g, "BOOLEAN NOT NULL DEFAULT FALSE")
        .replace(/\bINTEGER NOT NULL DEFAULT 1\b/g, "BOOLEAN NOT NULL DEFAULT TRUE")
    );
    const pgDb = drizzlePg(pool, { schema: pgSchema });
    return {
      dialect: "postgres",
      db: pgDb as unknown as AppDb,
      pgDb,
      close: async () => {
        await pool.end();
      }
    };
  }

  if (config.SQLITE_PATH !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(config.SQLITE_PATH)), { recursive: true });
  }
  const sqlite = new DatabaseSync(config.SQLITE_PATH);
  sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  sqlite.exec(SQLITE_DDL);

  const db = drizzleSqliteProxy(
    async (sql, params, method) => {
      const stmt = sqlite.prepare(sql);
      const bound = bindSqliteParams(params);
      if (method === "run") {
        stmt.run(...bound);
        return { rows: [] };
      }
      stmt.setReturnArrays(true);
      if (method === "get") {
        const row = stmt.get(...bound) as unknown[] | undefined;
        return { rows: row as unknown as unknown[] };
      }
      const rows = stmt.all(...bound) as unknown as unknown[][];
      return { rows };
    },
    { schema: sqliteSchema }
  );

  return {
    dialect: "sqlite",
    db,
    close: async () => {
      sqlite.close();
    }
  };
}

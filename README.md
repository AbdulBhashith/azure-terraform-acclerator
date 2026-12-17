# Enterprise Azure Terraform Automation Platform (TFAI)

Self-service enterprise control plane for generating, validating, merging, and deploying Azure infrastructure using **Microsoft Azure Verified Modules (AVM)**, **Cloud Adoption Framework (CAF) Landing Zones**, **Azure AI Landing Zones**, **GitHub**, and **Azure DevOps Repos & Pipelines**.

## Architecture

- **`apps/web`**: React 19 + TypeScript + Vite + Tailwind CSS + Monaco Diff Editor UI.
- **`apps/api`**: Fastify TypeScript API server, Drizzle ORM (`node:sqlite` local dev / PostgreSQL 16 production), AES-256-GCM token envelope encryption, RBAC, GitHub & Azure DevOps adapters, Terraform validator, AI Landing Zone composers, and Level 0 Bootstrap orchestrator.
- **`engines/hcl-engine`**: Go CLI built on HashiCorp `github.com/hashicorp/hcl/v2` (`hclsyntax` + `hclwrite`) for non-destructive AST inspection, duplicate prevention, comment preservation, and conflict-gated HCL merging.
- **`packages/shared`**: Shared TypeScript contracts, enterprise naming validators (`azure-level*`, `PL-*`, `VG-*`, `SF-*`), regional residency checks, and immutable `.tfstate` key derivation.
- **`catalog/` & `templates/`**: Declarative YAML AVM catalog (`catalog/avm-modules/`), enterprise policy guardrails, pinned AI Landing Zone baselines (`catalog/ai-landing-zones/`), enterprise AVM wrapper templates, 13-stage shared Azure DevOps YAML pipeline templates, and Level 0–2 Terraform blueprints.

## Prerequisites

- **Node.js** `>= 24` (`npm.cmd` on Windows if PowerShell blocks `npm.ps1`)
- **Go** `>= 1.24` (for building `engines/hcl-engine`)
- **Terraform CLI** `>= 1.13` (`windows_amd64` recommended for large multi-provider plans)
- **Azure CLI** (`az`) for live Azure subscription checks and Level 0 bootstrap
- **Docker** (optional, for PostgreSQL 16 via `docker-compose.yml`)

## Quick Start

```powershell
# 1. Build the Go HCL AST Engine
cd engines/hcl-engine
go build -o bin/hcl-engine.exe ./cmd/hcl-engine
cd ../..

# 2. Install workspace dependencies
npm.cmd install

# 3. Configure environment
copy .env.example .env

# 4. Build, typecheck, and run all test suites
npm.cmd run build
npm.cmd run typecheck
npm.cmd run test

# 5. Start API (port 4000) and Web UI (port 5173)
npm.cmd run dev:api
npm.cmd run dev:web
```

## Production Security Notes

- Set `NODE_ENV=production`, a 32-byte hex/base64 `TFAI_TOKEN_ENCRYPTION_KEY`, and a strong `TFAI_SESSION_SECRET` (`>= 32` chars). Startup fails fast if placeholders are detected.
- Configure `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` or `ADO_CLIENT_ID`/`ADO_CLIENT_SECRET`/`ADO_TENANT_ID` for OAuth flows.
- Use `DB_DIALECT=postgres` with `docker-compose.yml` or managed PostgreSQL 16 for multi-user deployments. Terraform `.tfstate` is never stored in the application database.

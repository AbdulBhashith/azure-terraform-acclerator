# InfraFlow (`azure-terraform-acclerator`)

An enterprise self-service platform for generating, validating, merging, and deploying Azure infrastructure using **Microsoft Azure Verified Modules (AVM)**, **Azure Cloud Adoption Framework (CAF) Landing Zones**, **Azure AI Landing Zones**, **GitHub**, and **Azure DevOps Repos & Pipelines**.

> **Core Workflow:**  
> `Sign In` → `Connect Git & Initialize AVM Modules` → `Level 0 (Foundation)` → `Level 1 (Central Governance)` → `Level 2 (Hub & Spoke Regions)` → `Level 3 (.tfvars Workloads & Multi-Resource PR)` → `Pipeline Deployment`

> [!WARNING]
> **Test with Local Gitea First (`dev-local` branch):** Running InfraFlow against a live GitHub or Azure DevOps account will automatically create multiple repositories (Shared Modules, Level 0, Level 1, Level 2, and Level 3) and Pull Requests, which can clutter your account or cause confusion. Use the **`dev-local`** branch with local **Gitea** and **Floci** first before connecting a production Git provider.

---

## Key Capabilities

- **Guided Sequential Provisioning (L0 → L3)**: Step-by-step workflow preventing downstream configuration before upstream governance and networking foundations are in place.
- **Official AVM Integration (164+ Modules)**: Full catalog of Microsoft AVM **Resources**, **Patterns**, and **Utilities** with pinned versions and complete Terraform Registry mandatory & optional input schemas.
- **Centralized Level 1 Governance**: Shared `versions.tf`, `providers.tf`, YAML Azure Policies, and RBAC definitions live centrally in Level 1; Level 2 and Level 3 repositories stay `.tfvars`-only with zero duplicated provider or version blocks.
- **Level 2 Hub-and-Spoke Architecture**: Generates regional Hub VNets, Spoke VNets, bidirectional VNet peerings, Private DNS zones, and `Azure/avm-ptn-alz-connectivity-hub-and-spoke-vnet/azurerm`.
- **Non-Destructive HCL AST Merging**: Powered by a Go `hclwrite`/`hclsyntax` CLI (`engines/hcl-engine`) to safely merge `.tfvars` changes without overwriting existing declarations, with conflict detection and rollback snapshots.
- **Multi-Resource PR Queue**: Queue one or multiple Azure resources (with Resource Group creation/existing mapping and VNet/NSG/NIC/Public IP dependency bindings) into a single Pull Request with explicit confirmation before pushing.
- **Azure Region Short Codes**: Uniform repository naming with location codes (`eastus` → `eu`, `eastus2` → `eu2`, `southeastasia` → `sea`, `eastasia` → `ea`, `australiaeast` → `ae`, etc.).
- **AI Landing Zone Baseline**: Integrated support for Microsoft Agent Landing Zone, Regional API Management AI Gateways, and traditional AI/ML workloads.

---

## Repository & Branch Strategy

| Branch | Purpose |
| :--- | :--- |
| **`main`** | Clean enterprise codebase targeting **GitHub**, **Azure DevOps**, and **Azure** (without local Docker test emulators). |
| **`dev-local`** | Full local development & sandbox testbed including **Gitea** (`docker-compose.gitea.yml`) and **Floci** local Azure emulator integration. |

---

## Architecture Overview

```text
azure-terraform-acclerator/
├── apps/
│   ├── web/                # React 19, TypeScript, Vite, Tailwind CSS, Monaco Diff Studio
│   └── api/                # Fastify API, Drizzle ORM (SQLite/PostgreSQL), RBAC, AES-256-GCM encryption
├── engines/
│   └── hcl-engine/         # Go HCL v2 AST parser, duplicate guard, and non-destructive merger
├── packages/
│   └── shared/             # Shared types, naming/region-code validators, immutable state key derivation
├── catalog/
│   ├── avm-modules/        # Curated AVM YAML schemas + cached official Registry inputs (164 modules)
│   ├── ai-landing-zones/   # Microsoft AI Landing Zone & AI Gateway baselines
│   └── enterprise-policies/# Enterprise guardrails
├── templates/
│   ├── level0-bootstrap/   # Level 0 remote backend & Workload Identity Federation templates
│   ├── level1-governance/  # Centralized Terraform providers, versions, policies & RBAC
│   ├── level2-regional/    # Hub VNet, Spoke VNet, bidirectional peering & ALZ pattern templates
│   └── shared-pipeline-templates/ # 13-stage reusable Azure DevOps YAML pipelines
└── docs/
    └── USER_GUIDE.md       # Step-by-step end-to-end user documentation
```

---

## Enterprise Naming & State Key Conventions

- **Shared Modules**: `azure-shared-avm-enterprise-modules`, `azure-shared-pipeline-templates`
- **Level 0**: `azure-level0-bootstrap` (`level0/bootstrap/terraform.tfstate`)
- **Level 1**: `azure-level1-governance` (`level1/governance/terraform.tfstate`)
- **Level 2**: `azure-level2-{americas|asia|australia}` (`level2/<region>/network/terraform.tfstate`)
- **AI Gateway**: `azure-platform-ai-gateway-{americas|asia|australia}` (`platform/ai-gateway/<region>/prd/infrastructure.tfstate`)
- **Level 3 Workloads**: `azure-level3-{app|ai-agent|ai-ml|ai-rag}-<app>-<locCode>` (`level3/<kind>/<app>/<region>/<env>/infrastructure.tfstate`)

---

## Prerequisites

- **Node.js** `>= 24` (`npm.cmd` on Windows PowerShell)
- **Go** `>= 1.24` (to build `engines/hcl-engine`)
- **Terraform CLI** `>= 1.13`
- **Azure CLI** (`az`) for optional live Azure subscription verification & bootstrap

---

## Run with Docker (Zero Local Dependencies)

Don't have Node.js, Go, or PostgreSQL installed locally? Run the entire stack (PostgreSQL 16 + Go HCL Engine + Fastify API + React Web Console) with one command:

```powershell
docker compose up --build
```

Once running:
- **Web Console:** `http://localhost:5173`
- **API Server:** `http://localhost:4000`

> **Note:** If port `5432` is already in use on your machine by a local PostgreSQL instance, stop it or change the host port mapping in `docker-compose.yml`.

---

## Quick Start (Local Development)

```powershell
# 1. Build the Go HCL AST Engine
cd engines/hcl-engine
go build -o bin/hcl-engine.exe ./cmd/hcl-engine
cd ../..

# 2. Install dependencies
npm.cmd install

# 3. Configure environment
copy .env.example .env

# 4. Build, typecheck, and run all test suites
npm.cmd run build
npm.cmd run typecheck
npm.cmd run test

# 5. Start API (http://localhost:4000) and Web Console (http://localhost:5173)
npm.cmd run dev:api
npm.cmd run dev:web
```

See [docs/USER_GUIDE.md](docs/USER_GUIDE.md) (also available in-app under **User Guide & Docs**) for a complete walkthrough from sign-in through Pull Request tracking.

---

## Security & Production Notes

- Set `NODE_ENV=production`, a 32-byte hex/base64 `TFAI_TOKEN_ENCRYPTION_KEY`, and a strong `TFAI_SESSION_SECRET` (`>= 32` characters).
- Configure `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` or `ADO_CLIENT_ID`/`ADO_CLIENT_SECRET`/`ADO_TENANT_ID` for OAuth flows.
- Use `DB_DIALECT=postgres` with PostgreSQL 16 for multi-user deployments. Terraform `.tfstate` is never stored in the application database.

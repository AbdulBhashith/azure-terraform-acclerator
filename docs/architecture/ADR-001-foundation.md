# ADR-001: Enterprise Azure Terraform Automation Platform Foundation

- **Status**: Accepted
- **Date**: 2026-12-17
- **Context**: Greenfield implementation in `c:\Users\Abdul\Downloads\tfai`. We need a production-grade control plane for generating, validating, and deploying Azure CAF Landing Zone and AI Landing Zone infrastructure using official AVM modules, without overwriting existing HCL or storing Terraform state in the application database.

## Decisions

1. **Workspace Monorepo**:
   - `@tfai/shared`: Canonical enterprise naming validators (`azure-level*`, `PL-*`, `VG-*`, `SF-*`), regional residency checks, and immutable Terraform state-key derivation.
   - `@tfai/api`: Fastify TypeScript backend enforcing RBAC, AES-256-GCM token envelope encryption, GitHub/Azure DevOps adapters, Terraform CLI sandbox execution, and audit logging.
   - `@tfai/web`: React 19 + TypeScript + Vite + Tailwind + Monaco Diff UI.
   - `engines/hcl-engine`: Dedicated Go module using `hashicorp/hcl/v2` (`hclwrite` & `hclsyntax`) for non-destructive HCL AST inspection and merging.
2. **Database Strategy**:
   - Drizzle ORM with Node 24's built-in `node:sqlite` for zero-native-compile local development and PostgreSQL 16 (`docker-compose.yml`) for multi-user enterprise deployment.
   - Only metadata, catalog definitions, changeset diffs, PR links, and audit logs live in the database. Terraform `.tfstate` remains exclusively in Azure Blob Storage backends.
3. **Production Approval Guardrail**:
   - The `prd` environment is seeded with `requires_approval = true` and `is_locked_approval = true`. API validation rejects any mutation attempting to disable production approval controls.

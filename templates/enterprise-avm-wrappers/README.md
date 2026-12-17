# Enterprise Shared AVM Wrapper Modules (`azure-shared-avm-enterprise-modules`)

This repository holds thin, enterprise-governed Terraform wrapper modules around **official Microsoft Azure Verified Modules (AVM)** without forking upstream AVM source code.

## Governance Enforced by Every Wrapper

- Standardized enterprise naming (`var.name` / naming conventions)
- Mandatory enterprise tags (`application`, `environment`, `region`, `landing_zone_level`, `managed_by`, `cost_center`)
- Diagnostic settings forwarded to Log Analytics (`var.log_analytics_workspace_id`)
- Entra Managed Identities enabled & local auth / shared keys disabled where supported
- Private networking & TLS 1.2+ security defaults
- Pinned upstream AVM module versions (never unpinned `latest`)

## Upstream Attribution

All underlying resource modules are consumed directly from the official [Terraform Registry `Azure/avm-*`](https://azure.github.io/Azure-Verified-Modules/) namespace under their original MIT licenses.

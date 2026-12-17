# Enterprise Shared Pipeline Templates (`azure-shared-pipeline-templates`)

Centralized reusable Azure DevOps YAML templates enforcing the 13-stage enterprise Terraform deployment lifecycle:

1. Parameter selection (`env`, `terraformDirectory`, `stateKeyPrefix`, `variableGroupPrefix`, `serviceConnection`)
2. Environment validation (`environments/<env>/terraform.tfvars` presence check)
3. Variable group loading (`VG-*` bound per environment)
4. Terraform formatting (`terraform fmt -check -recursive`)
5. Terraform initialization (`terraform init` against remote `azurerm` state key)
6. Terraform validation (`terraform validate`)
7. Security & compliance scans
8. Terraform plan (`-out=tfplan`)
9. Plan artifact publishing (`PublishPipelineArtifact`)
10. Manual approval where required (protected Azure DevOps Environment for `uat`/`prd`)
11. Apply the exact saved plan (`terraform apply -auto-approve tfplan`)
12. Post-deployment verification
13. Deployment notification

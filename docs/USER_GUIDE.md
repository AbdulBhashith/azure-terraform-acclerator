# Enterprise Azure Terraform Automation Platform – User Guide

Welcome! This step-by-step guide walks you through provisioning governed Azure infrastructure using **Microsoft Azure Verified Modules (AVM)** and the **Cloud Adoption Framework (CAF) Landing Zone hierarchy**—without needing to author raw Terraform code manually.

---

## End-to-End Workflow Overview

The platform follows a strict, sequential governance workflow:

1. **User Sign In**
2. **Connect Git (Azure DevOps / GitHub / Gitea) & Optional Azure Subscription**
3. **Automatic AVM Module Repository Setup** (`azure-shared-avm-enterprise-modules` + `azure-shared-pipeline-templates`)
4. **Level 0** – Initial Governance & Remote State Foundation (`azure-level0-bootstrap`)
5. **Level 1** – Centralized Governance, Providers, Version Constraints & YAML Policies (`azure-level1-governance`)
6. **Level 2** – Regional Hub & Spoke Architecture (`azure-level2-<region>`)
7. **Level 3** – `.tfvars`-Only Workload Configuration & Explicit Pull Request Creation (`azure-level3-<kind>-<app>-<region>`)

---

## Step 1: Sign In

1. Open the TFAI Console in your browser.
2. Enter your work email, display name, and workspace role (`Platform Administrator`, `Platform Engineer`, or `Workload Developer`).
3. Click **Sign In & Continue to Setup**.

---

## Step 2: Connect Azure DevOps / GitHub (and Optional Azure Subscription)

1. Navigate to **Setup & AVM Modules** in the left sidebar.
2. Under **Connect Git Provider**:
   - Choose **GitHub**, **Azure DevOps**, or **Gitea (Local Docker Test)**.
   - Enter your organization/account (and Azure DevOps project if applicable) and authorize with repository read/write & PR permissions.
3. Under **Azure Subscription (Optional)**:
   - Linking an Azure Subscription enables live `terraform apply` and Azure DevOps WIF pipelines.
   - **You do NOT need a subscription to proceed.** Click **Skip Subscription & Continue** to move ahead without blocking any Level 0–3 workflow.
4. Under **Automated AVM Repository Setup**:
   - Confirm cloning/mirroring all official Microsoft AVM modules (**Resources**, **Patterns**, and **Utilities**) and centralized pipeline templates.
   - Click **Initialize All AVM & Pipeline Repositories**. This creates `azure-shared-avm-enterprise-modules` and `azure-shared-pipeline-templates` automatically.

---

## Step 3: Configure Level 0 – Initial Governance Setup

- **Why Level 0 is required:** Terraform requires an isolated remote state backend, Key Vault, Log Analytics Workspace, and deployment federated identity before governance or workloads run.
- **What you configure:** Review/confirm the Level 0 remote state Storage Account name and Workload Identity federated subject, then click **Initialize & Complete Level 0**.
- Completing Level 0 unlocks **Level 1**.

---

## Step 4: Configure Level 1 – Centralized Governance & Providers

- **Why Level 1 is required:** Instead of repeating `provider "azurerm"`, `terraform { required_version }`, RBAC roles, and Azure Policy rules in every workload repo, **Level 1 maintains all shared Terraform governance centrally**:
  - `stacks/level1/versions.tf` (pinned Terraform version, `azurerm`, `azapi`, and `azurerm` remote backend)
  - `stacks/level1/providers.tf` (centralized provider blocks & `data.azurerm_client_config`)
  - `policies/*.yaml` & `rbac/role_assignments.yaml` in `azure-level1-governance`
- Review the centralized provider constraints and YAML governance baselines, then click **Initialize & Complete Level 1**.
- Completing Level 1 unlocks **Level 2**.

---

## Step 5: Configure Level 2 – Select Regions & Hub-and-Spoke Architecture

- **Why Level 2 is required:** Isolates regional Hub VNets, Firewalls, NSGs, and Private DNS zones per Azure geography.
- **What you configure:**
  1. Select one or more Azure regions (**Americas**, **Asia**, **Australia**).
  2. Optionally toggle Regional AI Gateway (`azure-platform-ai-gateway-<region>`).
  3. Click **Generate Level 2 Hub & Spoke Repositories** to create only the regional Level 2 repositories you selected.
- Completing Level 2 unlocks **Level 3**.

---

## Step 6: Configure Level 3 – Workload `.tfvars` & Pull Requests

1. Open **L3 · Workload Studio** from the sidebar.
2. Select your workload details:
   - **Application** (e.g., `terasmus`)
   - **Workload Pattern** (`app`, `ai-agent`, `ai-ml`, `ai-rag`)
   - **Region & Physical Azure Location** (e.g., `asia` → `southeastasia`)
   - **Environment** (`dev`, `uat`, or `prd`)
   - **Resource Type** (select one approved AVM module from the catalog)
3. **Understanding Mandatory vs Optional Inputs:**
   - **Mandatory (`Required`)**: Displayed normally with required validation; supply valid values where prompted.
   - **Optional (`Optional · Default`)**: **All optional variables supported by the official AVM module are shown** prepopulated with module defaults and visually greyed out initially. Click any optional field to customize it (use **Reset** anytime to return to the module default). Click `?` beside any field to read its Terraform variable name, HCL type, and description.
4. Click **Generate & Preview Code**:
   - Only resource-specific `.tfvars` files are generated in your Level 3 repository (for example `environments/dev/virtual_machines.tfvars`, `environments/dev/storage_account.tfvars`).
   - **No separate provider blocks or Terraform version constraints are duplicated in Level 3**—everything inherits from Level 1 governance.
   - Existing files and customizations are preserved using Go HCL AST merging.
5. **Confirm & Create Pull Request:**
   - Click **Confirm & Push**.
   - Review the pending files, target branch, and diff in the confirmation dialog asking:
     > *"Are you sure you want to push these changes and create a Pull Request?"*
   - Click **Yes, Push & Create Pull Request**. Track PR status under **Git & Pull Requests**.

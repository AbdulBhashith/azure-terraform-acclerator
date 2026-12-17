data "azurerm_client_config" "current" {}

resource "azurerm_management_group" "root" {
  name         = "mg-${var.enterprise_prefix}-root"
  display_name = "Enterprise Root"
}

resource "azurerm_management_group" "platform" {
  name                       = "mg-${var.enterprise_prefix}-platform"
  display_name               = "Platform"
  parent_management_group_id = azurerm_management_group.root.id
}

resource "azurerm_management_group" "landing_zones" {
  name                       = "mg-${var.enterprise_prefix}-landing-zones"
  display_name               = "Landing Zones"
  parent_management_group_id = azurerm_management_group.root.id
}

resource "azurerm_management_group" "ai_workloads" {
  name                       = "mg-${var.enterprise_prefix}-ai-workloads"
  display_name               = "AI Landing Zones"
  parent_management_group_id = azurerm_management_group.landing_zones.id
}

# AI Governance Policy 1: Approved AI Service Kinds & Public Access Restriction
resource "azurerm_policy_definition" "ai_service_security" {
  name                = "pol-ai-service-security-baseline"
  policy_type         = "Custom"
  mode                = "Indexed"
  display_name        = "Enterprise AI Services: Disable Local Auth & Public Network Access"
  management_group_id = azurerm_management_group.root.id

  metadata = jsonencode({
    category = "AI Governance"
  })

  policy_rule = jsonencode({
    if = {
      allOf = [
        {
          field  = "type"
          equals = "Microsoft.CognitiveServices/accounts"
        },
        {
          anyOf = [
            {
              field = "kind"
              notIn = "[parameters('approvedAiKinds')]"
            },
            {
              field     = "Microsoft.CognitiveServices/accounts/publicNetworkAccess"
              notEquals = "Disabled"
            },
            {
              field     = "Microsoft.CognitiveServices/accounts/disableLocalAuth"
              notEquals = true
            }
          ]
        }
      ]
    }
    then = {
      effect = "deny"
    }
  })

  parameters = jsonencode({
    approvedAiKinds = {
      type = "Array"
    }
  })
}

# AI Governance Policy 2: Approved AI Regions (Data Residency)
resource "azurerm_policy_definition" "ai_approved_regions" {
  name                = "pol-ai-approved-regions"
  policy_type         = "Custom"
  mode                = "Indexed"
  display_name        = "Enterprise AI Services: Enforce Approved Regions"
  management_group_id = azurerm_management_group.root.id

  metadata = jsonencode({
    category = "AI Governance"
  })

  policy_rule = jsonencode({
    if = {
      allOf = [
        {
          field = "type"
          in    = ["Microsoft.CognitiveServices/accounts", "Microsoft.Search/searchServices", "Microsoft.MachineLearningServices/workspaces"]
        },
        {
          field = "location"
          notIn = "[parameters('approvedLocations')]"
        }
      ]
    }
    then = {
      effect = "deny"
    }
  })

  parameters = jsonencode({
    approvedLocations = {
      type = "Array"
    }
  })
}

# AI Governance Policy 3: Approved Model Deployments
resource "azurerm_policy_definition" "ai_approved_models" {
  name                = "pol-ai-approved-models"
  policy_type         = "Custom"
  mode                = "All"
  display_name        = "Enterprise AI Services: Restrict Deployments to Approved Models"
  management_group_id = azurerm_management_group.root.id

  metadata = jsonencode({
    category = "AI Governance"
  })

  policy_rule = jsonencode({
    if = {
      allOf = [
        {
          field  = "type"
          equals = "Microsoft.CognitiveServices/accounts/deployments"
        },
        {
          field = "Microsoft.CognitiveServices/accounts/deployments/model.name"
          notIn = "[parameters('approvedModels')]"
        }
      ]
    }
    then = {
      effect = "deny"
    }
  })

  parameters = jsonencode({
    approvedModels = {
      type = "Array"
    }
  })
}

resource "azurerm_policy_set_definition" "ai_governance_initiative" {
  name                = "init-enterprise-ai-governance"
  policy_type         = "Custom"
  display_name        = "Enterprise AI Governance & Data Protection Initiative"
  management_group_id = azurerm_management_group.root.id

  parameters = jsonencode({
    approvedAiKinds   = { type = "Array" }
    approvedLocations = { type = "Array" }
    approvedModels    = { type = "Array" }
  })

  policy_definition_reference {
    policy_definition_id = azurerm_policy_definition.ai_service_security.id
    parameter_values = jsonencode({
      approvedAiKinds = { value = "[parameters('approvedAiKinds')]" }
    })
  }

  policy_definition_reference {
    policy_definition_id = azurerm_policy_definition.ai_approved_regions.id
    parameter_values = jsonencode({
      approvedLocations = { value = "[parameters('approvedLocations')]" }
    })
  }

  policy_definition_reference {
    policy_definition_id = azurerm_policy_definition.ai_approved_models.id
    parameter_values = jsonencode({
      approvedModels = { value = "[parameters('approvedModels')]" }
    })
  }
}

resource "azurerm_management_group_policy_assignment" "ai_governance" {
  name                 = "asg-ai-governance"
  management_group_id  = azurerm_management_group.ai_workloads.id
  policy_definition_id = azurerm_policy_set_definition.ai_governance_initiative.id
  display_name         = "Enterprise AI Governance Controls"

  parameters = jsonencode({
    approvedAiKinds   = { value = var.approved_ai_kinds }
    approvedLocations = { value = var.approved_ai_regions }
    approvedModels    = { value = var.approved_ai_models }
  })
}

output "management_group_ids" {
  value = {
    root          = azurerm_management_group.root.id
    platform      = azurerm_management_group.platform.id
    landing_zones = azurerm_management_group.landing_zones.id
    ai_workloads  = azurerm_management_group.ai_workloads.id
  }
}

output "ai_governance_initiative_id" {
  value = azurerm_policy_set_definition.ai_governance_initiative.id
}

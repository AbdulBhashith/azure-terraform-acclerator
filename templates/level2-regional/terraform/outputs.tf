output "hub_vnet_id" {
  value = module.hub_vnet.resource_id
}

output "hub_subnet_ids" {
  value = { for k, s in module.hub_vnet.subnets : k => s.resource_id }
}

output "spoke_vnet_id" {
  value = module.spoke_vnet.resource_id
}

output "spoke_subnet_ids" {
  value = { for k, s in module.spoke_vnet.subnets : k => s.resource_id }
}

output "log_analytics_workspace_id" {
  value = module.log_analytics.resource_id
}

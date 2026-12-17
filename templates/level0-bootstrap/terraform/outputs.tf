output "tfstate_storage_account_id" {
  value = module.tfstate_storage.resource_id
}

output "key_vault_uri" {
  value = try(module.key_vault.resource.vault_uri, null)
}

output "log_analytics_workspace_id" {
  value = module.log_analytics.resource_id
}

output "deployment_identity_client_id" {
  value = try(module.deployment_identity.resource.client_id, null)
}

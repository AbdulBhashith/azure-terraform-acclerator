output "aks_cluster_id" {
  value = module.aks.resource_id
}

output "aks_fqdn" {
  value = try(module.aks.resource.fqdn, null)
}

output "aks_oidc_issuer_url" {
  value = try(module.aks.resource.oidc_issuer_url, null)
}

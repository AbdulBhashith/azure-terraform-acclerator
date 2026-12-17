variable "name" { type = string }
variable "location" { type = string }
variable "resource_group_id" { type = string }
variable "address_space" { type = list(string) }
variable "default_subnet_prefix" { type = string }
variable "private_endpoint_subnet_prefix" { type = string }
variable "log_analytics_workspace_id" {
  type    = string
  default = null
}
variable "tags" {
  type    = map(string)
  default = {}
}

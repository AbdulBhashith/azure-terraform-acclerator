variable "region" {
  type        = string
  description = "Enterprise regional zone (americas, asia, australia)."
}

variable "location" {
  type        = string
  description = "Approved Azure physical region."
}

variable "hub_address_space" {
  type        = list(string)
  description = "Regional hub VNet CIDR."
}

variable "spoke_address_space" {
  type        = list(string)
  description = "Regional workload spoke VNet CIDR peered to the regional hub."
  default     = ["10.21.0.0/16"]
}

variable "allow_forwarded_traffic" {
  type        = bool
  description = "Allow forwarded traffic across Hub-and-Spoke VNet peering."
  default     = true
}

variable "allow_gateway_transit" {
  type        = bool
  description = "Allow Hub gateway transit to Spoke VNet."
  default     = true
}

variable "enable_hub_spoke_pattern" {
  type        = bool
  description = "Enable official AVM ALZ Hub-and-Spoke Connectivity Pattern (Azure/avm-ptn-alz-connectivity-hub-and-spoke-vnet/azurerm)."
  default     = true
}

variable "enable_azure_firewall" {
  type    = bool
  default = true
}

variable "enable_hybrid_gateway" {
  type    = bool
  default = false
}

variable "cost_center" {
  type    = string
  default = "CC-NETWORK-L2"
}

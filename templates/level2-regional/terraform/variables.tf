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

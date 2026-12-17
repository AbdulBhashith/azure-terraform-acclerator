variable "enterprise_prefix" {
  type    = string
  default = "ent"
}

variable "approved_ai_regions" {
  type    = list(string)
  default = ["eastus2", "centralus", "southeastasia", "eastasia", "japaneast", "australiaeast"]
}

variable "approved_ai_kinds" {
  type    = list(string)
  default = ["AIServices", "OpenAI", "ContentSafety"]
}

variable "approved_ai_models" {
  type    = list(string)
  default = ["gpt-4o", "gpt-4o-mini", "text-embedding-3-large"]
}

variable "log_analytics_workspace_id" {
  type        = string
  description = "Central Level 0 Log Analytics Workspace ID for diagnostic settings policies."
  default     = ""
}

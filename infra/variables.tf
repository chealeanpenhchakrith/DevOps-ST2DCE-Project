variable "cluster_name" {
  description = "Name of the kind cluster. Use a different name per ephemeral environment."
  type        = string
  default     = "library"
}

variable "node_image" {
  description = "kind node image, pinned so every environment runs the same Kubernetes version."
  type        = string
  default     = "kindest/node:v1.37.0"
}

variable "worker_count" {
  description = "Number of worker nodes (the 2 API replicas are spread over them)."
  type        = number
  default     = 2

  validation {
    condition     = var.worker_count >= 0 && var.worker_count <= 5
    error_message = "worker_count must be between 0 and 5."
  }
}

variable "namespace" {
  description = "Namespace of the application (must match k8s/kustomization.yaml)."
  type        = string
  default     = "library"
}

variable "db_user" {
  description = "PostgreSQL user of the application. The password is generated."
  type        = string
  default     = "library"
}

variable "enable_monitoring" {
  description = "Install the observability stack (Prometheus, Grafana, Alertmanager, Loki, Alloy)."
  type        = bool
  default     = true
}

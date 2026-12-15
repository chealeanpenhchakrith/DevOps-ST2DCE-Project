output "cluster_name" {
  description = "Name of the kind cluster."
  value       = kind_cluster.this.name
}

output "kube_context" {
  description = "kubectl context of the cluster."
  value       = kind_cluster.this.context_name
}

output "kubeconfig_path" {
  description = "Kubeconfig of the cluster: export KUBECONFIG=$(terraform -chdir=infra output -raw kubeconfig_path)"
  value       = kind_cluster.this.kubeconfig_path
}

output "namespace" {
  description = "Namespace of the application."
  value       = kubernetes_namespace_v1.app.metadata[0].name
}

output "db_secret_name" {
  description = "Secret holding the database credentials."
  value       = kubernetes_secret_v1.db_credentials.metadata[0].name
}

output "grafana_admin_password" {
  description = "Grafana admin password (user: admin): terraform -chdir=infra output -raw grafana_admin_password"
  value       = var.enable_monitoring ? random_password.grafana_admin[0].result : null
  sensitive   = true
}

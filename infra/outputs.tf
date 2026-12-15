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

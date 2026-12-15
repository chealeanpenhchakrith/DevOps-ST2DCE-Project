# Observability stack, installed with Helm. Chart values live in monitoring/values/,
# alert rules, SLO and dashboards in monitoring/ (applied with kubectl apply -k monitoring).

locals {
  monitoring_count = var.enable_monitoring ? 1 : 0
  values_dir       = "${path.module}/../monitoring/values"
}

resource "kubernetes_namespace_v1" "monitoring" {
  count = local.monitoring_count

  metadata {
    name = "monitoring"
    labels = {
      "app.kubernetes.io/managed-by" = "terraform"
    }
  }
}

resource "random_password" "grafana_admin" {
  count = local.monitoring_count

  length  = 20
  special = false
}

# Prometheus, Alertmanager, Grafana, kube-state-metrics, node-exporter
resource "helm_release" "kube_prometheus_stack" {
  count = local.monitoring_count

  name       = "kube-prometheus-stack"
  repository = "https://prometheus-community.github.io/helm-charts"
  chart      = "kube-prometheus-stack"
  version    = "96.2.2"
  namespace  = kubernetes_namespace_v1.monitoring[0].metadata[0].name
  timeout    = 600

  values = [file("${local.values_dir}/kube-prometheus-stack.yaml")]

  set_sensitive = [{
    name  = "grafana.adminPassword"
    value = random_password.grafana_admin[0].result
  }]
}

# Log storage
resource "helm_release" "loki" {
  count = local.monitoring_count

  name       = "loki"
  repository = "https://grafana.github.io/helm-charts"
  chart      = "loki"
  version    = "7.7.0"
  namespace  = kubernetes_namespace_v1.monitoring[0].metadata[0].name
  timeout    = 600

  values = [file("${local.values_dir}/loki.yaml")]
}

# Log collection: tails every pod's stdout and ships it to Loki
resource "helm_release" "alloy" {
  count = local.monitoring_count

  name       = "alloy"
  repository = "https://grafana.github.io/helm-charts"
  chart      = "alloy"
  version    = "1.17.0"
  namespace  = kubernetes_namespace_v1.monitoring[0].metadata[0].name

  values = [file("${local.values_dir}/alloy.yaml")]

  depends_on = [helm_release.loki]
}

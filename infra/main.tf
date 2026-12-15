# --- Cluster -----------------------------------------------------------------

resource "kind_cluster" "this" {
  name            = var.cluster_name
  node_image      = var.node_image
  wait_for_ready  = true
  kubeconfig_path = abspath("${path.module}/kubeconfig-${var.cluster_name}")

  kind_config {
    kind        = "Cluster"
    api_version = "kind.x-k8s.io/v1alpha4"

    node {
      role = "control-plane"
    }

    dynamic "node" {
      for_each = range(var.worker_count)
      content {
        role = "worker"
      }
    }
  }
}

# --- Namespace ---------------------------------------------------------------

resource "kubernetes_namespace_v1" "app" {
  metadata {
    name = var.namespace
    labels = {
      "app.kubernetes.io/part-of"    = "library"
      "app.kubernetes.io/managed-by" = "terraform"
    }
  }
}

# --- Supporting resources ------------------------------------------------------

# Generated on every new environment: no password is ever written in the repo.
resource "random_password" "db" {
  length  = 24
  special = false # embedded in DATABASE_URL, keep it URL-safe
}

resource "kubernetes_secret_v1" "db_credentials" {
  metadata {
    name      = "library-db-credentials"
    namespace = kubernetes_namespace_v1.app.metadata[0].name
  }

  data = {
    POSTGRES_USER     = var.db_user
    POSTGRES_PASSWORD = random_password.db.result
  }
}

# Schema and seed scripts mounted in /docker-entrypoint-initdb.d by PostgreSQL.
resource "kubernetes_config_map_v1" "postgres_initdb" {
  metadata {
    name      = "postgres-initdb"
    namespace = kubernetes_namespace_v1.app.metadata[0].name
  }

  data = {
    for f in fileset("${path.module}/../app/db", "*.sql") :
    f => file("${path.module}/../app/db/${f}")
  }
}

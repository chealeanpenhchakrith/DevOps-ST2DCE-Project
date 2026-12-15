# Infrastructure as Code

Terraform code that provisions a complete environment for the application:

| Resource | File | Purpose |
|---|---|---|
| `kind_cluster.this` | `main.tf` | Kubernetes cluster (1 control plane + `worker_count` workers), pinned node image |
| `kubernetes_namespace_v1.app` | `main.tf` | `library` namespace |
| `random_password.db` + `kubernetes_secret_v1.db_credentials` | `main.tf` | Database credentials, password generated for each environment (never in Git) |
| `kubernetes_config_map_v1.postgres_initdb` | `main.tf` | Schema and seed scripts read from `app/db/*.sql` |
| `helm_release.kube_prometheus_stack` | `monitoring.tf` | Prometheus, Alertmanager, Grafana (admin password generated) |
| `helm_release.loki` + `helm_release.alloy` | `monitoring.tf` | Centralized logs: Alloy ships every pod's stdout to Loki |

The application itself (`k8s/`) is deployed with `kubectl apply -k k8s` on top of it, and its
alerts and dashboard (`monitoring/`) with `kubectl apply -k monitoring`.

## Prerequisites

- Terraform >= 1.9
- Docker (kind runs the Kubernetes nodes as containers)
- `kubectl`, and the [`kind`](https://kind.sigs.k8s.io/) CLI to load the image into the cluster

## Create

```bash
terraform -chdir=infra init
terraform -chdir=infra plan
terraform -chdir=infra apply

# The kubeconfig is written to infra/kubeconfig-<cluster_name> (git-ignored), ~/.kube/config is untouched
export KUBECONFIG=$(terraform -chdir=infra output -raw kubeconfig_path)
kubectl get nodes
```

Then deploy the application: see [`k8s/README.md`](../k8s/README.md).

## Destroy

```bash
terraform -chdir=infra destroy
```

## Variables and outputs

| Variable | Default | Description |
|---|---|---|
| `cluster_name` | `library` | kind cluster name, one per environment |
| `node_image` | `kindest/node:v1.37.0` | Kubernetes version of the nodes |
| `worker_count` | `2` | Worker nodes (0 to 5) |
| `namespace` | `library` | Namespace of the application, must match `k8s/kustomization.yaml` |
| `db_user` | `library` | PostgreSQL user, the password is generated |
| `enable_monitoring` | `true` | Install the observability stack (`false` in the CI to keep it fast) |

Outputs: `cluster_name`, `kube_context`, `kubeconfig_path`, `namespace`, `db_secret_name`,
`grafana_admin_password` (sensitive)
(`terraform -chdir=infra output`).

Example: a second environment next to the first one, in its own state:

```bash
terraform -chdir=infra workspace new review
terraform -chdir=infra apply -var cluster_name=library-review
```

## State

The state is stored **locally** (`infra/terraform.tfstate`, git-ignored). This is a deliberate
choice: every environment is ephemeral and lives on a single machine (a laptop or a CI runner),
then is destroyed, so there is no state to share between people.

For a long-lived shared environment, the state would move to a remote backend with locking,
for example an S3 bucket (`backend "s3"` with `use_lockfile = true`) or HCP Terraform, by adding
a `backend` block in `versions.tf` and running `terraform init -migrate-state`.

## Ephemeral environment in the CI

The `deploy-ephemeral` job of `.github/workflows/ci.yml` runs on every pull request and every
push to `main`:

1. `terraform apply` creates a fresh cluster on the GitHub runner (without the monitoring stack)
2. the image built and scanned earlier in the pipeline (tag = commit SHA) is loaded into the cluster
3. `kubectl apply -k k8s` deploys the application with that tag
4. a smoke test calls `/health`, `/books` and `/metrics`
5. `terraform destroy` always runs at the end, even when a previous step failed

The `terraform` job runs `terraform fmt -check`, `terraform validate` and `terraform plan` before.

# Kubernetes deployment

Plain manifests assembled with Kustomize (built into `kubectl`, no extra tool needed).

```
k8s/
├── kustomization.yaml     # entry point: namespace, labels, image tag (commit SHA)
├── namespace.yaml         # "library" namespace (manual deploy only, Terraform creates it)
├── configmap.yaml         # non-sensitive config (port, DB host/name)
├── secret.example.yaml    # template for DB credentials (real file is git-ignored)
├── api/
│   ├── deployment.yaml    # 2 replicas, rolling update, probes, requests/limits
│   └── service.yaml       # ClusterIP, port 80 -> 3000
└── postgres/
    ├── statefulset.yaml   # PostgreSQL 16 + 1Gi PVC, init scripts from app/db
    └── service.yaml       # headless service "postgres"
```

## What is in the manifests

| Requirement | Where |
|---|---|
| Deployment, Service, ConfigMap, Secret | `api/`, `configmap.yaml`, `secret.example.yaml` |
| Liveness / readiness probes | API: readiness `GET /health` (checks the DB), liveness TCP on the port (a DB outage must not restart the API). PostgreSQL: `pg_isready` |
| Requests / limits | on every container |
| 2 replicas + rolling update | `maxSurge: 1`, `maxUnavailable: 0`: capacity never drops during a rollout |
| Traceability | image tag = full commit SHA (`images` in `kustomization.yaml`), `revisionHistoryLimit: 10` |
| Security | non-root user, read-only root filesystem (API), all capabilities dropped, no service account token |

## Deploy

The namespace, the database Secret and the `postgres-initdb` ConfigMap are not part of
`kustomization.yaml`: they are created by Terraform (recommended) or by hand.

The image on `ghcr.io` is private. On kind, build it and load it into the cluster
(the tag must match `newTag` in `kustomization.yaml`). On another cluster, create an
`imagePullSecret` for `ghcr.io` or make the package public.

### With Terraform (recommended)

`infra/` creates a kind cluster, the namespace, a generated database password and the
init scripts (see [`infra/README.md`](../infra/README.md)). From the repository root:

```bash
terraform -chdir=infra init
terraform -chdir=infra apply
export KUBECONFIG=$(terraform -chdir=infra output -raw kubeconfig_path)

TAG=$(grep newTag k8s/kustomization.yaml | awk '{print $2}')
docker build -t ghcr.io/chealeanpenhchakrith/devops-st2dce-project:$TAG .
kind load docker-image --name library ghcr.io/chealeanpenhchakrith/devops-st2dce-project:$TAG

kubectl apply -k k8s
kubectl -n library rollout status statefulset/postgres
kubectl -n library rollout status deployment/library-api
```

### By hand, on any cluster

From the repository root, with `kubectl` pointing to the cluster:

```bash
# 1. Namespace
kubectl apply -f k8s/namespace.yaml

# 2. Database credentials (never committed)
cp k8s/secret.example.yaml k8s/secret.yaml
# edit k8s/secret.yaml: set POSTGRES_USER and POSTGRES_PASSWORD (URL-safe characters)
kubectl apply -f k8s/secret.yaml

# 3. Schema and seed scripts, taken from app/db
kubectl -n library create configmap postgres-initdb --from-file=app/db \
  --dry-run=client -o yaml | kubectl apply -f -

# 4. Everything else
kubectl apply -k k8s
kubectl -n library rollout status statefulset/postgres
kubectl -n library rollout status deployment/library-api
```

Check that it works:

```bash
kubectl -n library port-forward svc/library-api 8080:80
curl localhost:8080/health    # {"status":"ok","database":"connected"}
curl localhost:8080/books
curl localhost:8080/metrics
```

## Deploy a new version

Set `newTag` in `kustomization.yaml` to the commit SHA of the image to deploy, then:

```bash
kubectl apply -k k8s
kubectl -n library rollout status deployment/library-api
```

## Rollout history and rollback

```bash
kubectl -n library rollout history deployment/library-api
kubectl -n library rollout history deployment/library-api --revision=2   # shows the image (commit SHA)
kubectl -n library rollout undo deployment/library-api                    # back to the previous revision
kubectl -n library rollout undo deployment/library-api --to-revision=1
```

## Destroy

```bash
terraform -chdir=infra destroy        # with Terraform: removes the whole cluster
kubectl delete namespace library      # by hand: removes everything, including the database volume
```

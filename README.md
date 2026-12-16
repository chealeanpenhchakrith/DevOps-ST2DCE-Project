# Library API: DevOps project (ST2DCE)

TEAM MEMBER :
  - DING Chengfeng
  - LEE Zhuo Chan Stive
  - CHEA Leanpenhchakrith

AI USAGE : 
  - LLM (Claude and Gemini) : coding assistant

A small REST API to manage books, backed by PostgreSQL. The application is intentionally simple:
the project is about **operating** it with a complete DevOps toolchain, from the source code to a
monitored and reproducible deployment on Kubernetes.

| Area | Tools |
|---|---|
| Application | Node.js 22, TypeScript, Express, PostgreSQL 16, pino (JSON logs), prom-client (metrics) |
| CI/CD | GitHub Actions: lint, unit tests, `npm audit`, Trivy, image push to ghcr.io, Terraform plan, deployment to an ephemeral environment |
| Containers | Multi-stage Dockerfile, non-root user, pinned base image |
| Orchestration | Kubernetes (kind), Kustomize |
| Infrastructure as Code | Terraform (kind, kubernetes, helm providers) |
| Observability | Prometheus, Alertmanager, Grafana, Loki, Alloy |

## Architecture

```mermaid
flowchart LR
  dev[Developer] -->|pull request| gh[GitHub]

  subgraph ci [GitHub Actions]
    direction TB
    q[Lint, tests, build, npm audit] --> img[Docker build + Trivy scan]
    tf[Terraform fmt, validate, plan]
    img --> eph[Ephemeral environment:<br/>terraform apply, deploy, smoke test, destroy]
    tf --> eph
    img -->|push to main| reg[(ghcr.io<br/>image:commit-sha)]
  end
  gh --> ci

  subgraph cluster [Kubernetes cluster, provisioned by Terraform]
    subgraph ns [namespace library]
      svc[Service library-api] --> api1[API pod 1]
      svc --> api2[API pod 2]
      api1 --> pg[(PostgreSQL<br/>StatefulSet + PVC)]
      api2 --> pg
    end
    subgraph mon [namespace monitoring]
      prom[Prometheus] --> am[Alertmanager]
      graf[Grafana]
      alloy[Alloy] --> loki[(Loki)]
    end
    prom -->|scrape /metrics| api1
    prom -->|scrape /metrics| api2
    alloy -->|read stdout| api1
    graf --> prom
    graf --> loki
  end
  reg -.->|image| api1
  user[Client] -->|HTTP| svc
```

More details and design decisions: [`docs/architecture.md`](docs/architecture.md).

## Repository structure

```
.
├── app/                   # application: src/ (TypeScript), db/ (schema + seed SQL)
├── Dockerfile             # multi-stage image, non-root
├── docker-compose.yml     # local run: API + PostgreSQL
├── .github/workflows/     # CI/CD pipeline
├── k8s/                   # Kubernetes manifests (Kustomize)
├── infra/                 # Terraform: cluster, namespaces, secrets, monitoring stack
├── monitoring/            # alert rules, SLO, Grafana dashboard, Helm values
└── docs/                  # architecture, runbook, incident timeline, postmortem
```

## API

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | `200` when the database answers, `503` otherwise (readiness probe) |
| `GET` | `/metrics` | Prometheus metrics |
| `GET` | `/books` | List the books |
| `GET` | `/books/:id` | Get one book |
| `POST` | `/books` | Create a book: `{"title": "...", "author": "...", "published_year": 2018}` |
| `PUT` | `/books/:id` | Update a book |
| `DELETE` | `/books/:id` | Delete a book |

## Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Node.js + npm | 22 | running the API without Docker, tests |
| Docker | 24+ | images, kind |
| Terraform | 1.9+ | infrastructure |
| kubectl | 1.30+ | deployment |
| kind | 0.29+ | loading the image into the local cluster |

## Run locally

With Docker Compose (API on port 3000, PostgreSQL on port 5433):

```bash
cp .env.example .env
# edit .env: POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB and
# DATABASE_URL=postgres://<user>:<password>@localhost:5433/<db>
docker compose up --build
curl localhost:3000/health
```

Or the API on the host with hot reload, PostgreSQL in Docker:

```bash
npm ci
docker compose up -d db
PORT=3000 npm run dev
```

Quality checks (the same as the CI):

```bash
npm run lint
npm test
npm run build
```

## Deploy

Everything below runs from the repository root, on a machine with Docker running.

```bash
# 1. Infrastructure: kind cluster, namespaces, DB secret, monitoring stack (~5 min)
terraform -chdir=infra init
terraform -chdir=infra apply
export KUBECONFIG=$(terraform -chdir=infra output -raw kubeconfig_path)

# 2. Image: the tag must match newTag in k8s/kustomization.yaml (a commit SHA)
TAG=$(grep newTag k8s/kustomization.yaml | awk '{print $2}')
docker build -t ghcr.io/chealeanpenhchakrith/devops-st2dce-project:$TAG .
kind load docker-image --name library ghcr.io/chealeanpenhchakrith/devops-st2dce-project:$TAG

# 3. Application
kubectl apply -k k8s
kubectl -n library rollout status statefulset/postgres
kubectl -n library rollout status deployment/library-api

# 4. Alerts, SLO and dashboard
kubectl apply -k monitoring
```

Check:

```bash
kubectl -n library port-forward svc/library-api 8080:80
curl localhost:8080/health   # {"status":"ok","database":"connected"}
curl localhost:8080/books
```

Grafana, Prometheus and log queries: [`monitoring/README.md`](monitoring/README.md).
Updating the version, rollback and rollout history: [`k8s/README.md`](k8s/README.md).
Terraform variables and state: [`infra/README.md`](infra/README.md).

## Destroy

```bash
terraform -chdir=infra destroy
```

This deletes the whole kind cluster, including the database volume and the monitoring data.

## CI/CD pipeline

`.github/workflows/ci.yml` runs on every pull request to `development` or `main`, and on every
push to `main`. Any failing step stops the pipeline.

| Job | Steps |
|---|---|
| Lint, Test, Build & Dependency Audit | `npm ci`, ESLint, Vitest, `tsc`, `npm audit --audit-level=high` |
| Docker Build, Trivy Scan & Push | build the image tagged with the commit SHA, Trivy scan (fails on fixable HIGH/CRITICAL), push to ghcr.io on `main` only |
| Terraform Format, Validate & Plan | `terraform fmt -check`, `validate`, `plan` |
| Deploy to Ephemeral Environment | `terraform apply` a fresh cluster on the runner, deploy the scanned image, smoke test, `terraform destroy` |

Branching: `feat/*` and `fix/*` branches, pull request to `development` with a review, then
`development` is merged into `main`.

## Hybrid and multi-cloud

The design keeps the application independent from where it runs, so it extends to several
clouds or to a mix of on-premises and cloud:

- **Portable workloads.** The application is plain Kubernetes objects (Deployment, StatefulSet,
  Service, ConfigMap, Secret) with no cloud-specific resource. The same `k8s/` base runs on kind,
  EKS, GKE, AKS or an on-premises cluster. Differences per target (replicas, storage class, ingress)
  would go into Kustomize overlays (`k8s/overlays/aws`, `k8s/overlays/onprem`, ...).
- **One Terraform layer per provider.** Only `kind_cluster` is tied to the local target. For a cloud,
  it is replaced by the provider's cluster module (EKS, GKE, AKS), while the namespace, secret and
  monitoring resources stay the same because they only use the `kubernetes` and `helm` providers.
  Each cluster gets its own state in a shared remote backend (S3, GCS, HCP Terraform).
- **One image for every cluster.** The CI builds and scans a single image tagged with the commit SHA.
  Every cluster pulls the same tag from a registry they can all reach, so the version is identical
  everywhere and traceable to a commit.
- **Deployment to several clusters.** With GitOps (Argo CD `ApplicationSet` or Flux), each cluster
  syncs from the same repository, which avoids giving the CI credentials to every cloud.
- **Traffic.** Each cluster exposes the API through its own ingress; a global DNS or load balancer
  (latency or failover routing) spreads the users and removes a cluster that fails its health check.
- **Data.** The database is the hard part: one primary (for example a managed PostgreSQL in one cloud)
  with read replicas or a standby in the other site, and a documented failover. The API only needs a
  `DATABASE_URL`, so it does not change.
- **Central observability.** Each cluster keeps its Prometheus and Alloy, which push to a central
  store (Prometheus `remote_write` to Thanos or Mimir, logs to a central Loki) with a `cluster` label,
  so one Grafana and one set of alerts cover every site.
- **Secrets.** The generated Kubernetes Secret would be replaced by External Secrets Operator reading
  from each provider's secret manager or a shared Vault.

## Documentation

| Document | Content |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | Components, flows, design decisions |
| [`docs/runbook.md`](docs/runbook.md) | What to do when an alert fires |
| [`docs/incident-timeline.md`](docs/incident-timeline.md) | Timeline of the incident of 2026-12-15 |
| [`docs/postmortem.md`](docs/postmortem.md) | Blameless postmortem of that incident |
| [`k8s/README.md`](k8s/README.md) | Kubernetes manifests, rollout, rollback |
| [`infra/README.md`](infra/README.md) | Terraform, state, ephemeral environment |
| [`monitoring/README.md`](monitoring/README.md) | Metrics, SLO, alerts, log queries |

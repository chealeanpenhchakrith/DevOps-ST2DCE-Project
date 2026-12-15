# Runbook: Library API

What to do when an alert fires. Each alert links to its section through its `runbook` annotation.

## Before you start

```bash
export KUBECONFIG=$(terraform -chdir=infra output -raw kubeconfig_path)

kubectl -n library get pods,svc,endpoints
kubectl -n library rollout history deployment/library-api

# Grafana (dashboard "Library API"), Prometheus, Alertmanager: see monitoring/README.md
kubectl -n monitoring port-forward svc/kube-prometheus-stack-grafana 3000:80
```

Incident lifecycle, for every scenario:

1. **Detect**: acknowledge the alert, note the time, open `docs/incident-timeline.md`.
2. **Mitigate**: restore the service first (rollback, restart, scale). Understanding comes later.
3. **Fix**: correct the root cause with a normal pull request.
4. **Verify**: dashboard back to normal, alert resolved, smoke test OK.
5. **All-clear**: announce the end of the incident, then write the postmortem (`docs/postmortem.md`).

Smoke test used in the *Verify* steps:

```bash
kubectl -n library port-forward svc/library-api 8080:80 &
curl -s localhost:8080/health      # {"status":"ok","database":"connected"}
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/books   # 200
```

---

## API is down (no ready pod)

**Alert**: `LibraryApiUnavailable` (critical). No `library-api` pod is ready, every request fails.

### Diagnose

```bash
kubectl -n library get pods -l app.kubernetes.io/name=library-api
kubectl -n library describe pod -l app.kubernetes.io/name=library-api | grep -A10 Events
kubectl -n library get pods -l app.kubernetes.io/name=postgres
```

| What you see | Likely cause | Go to |
|---|---|---|
| API pods `Running` but `0/1`, events `Readiness probe failed: 503` | `/health` cannot reach the database | A |
| API pods in `CrashLoopBackOff` | the new version crashes at startup, or the process crashes on a DB error | B |
| `ImagePullBackOff` / `ErrImagePull` | wrong tag, or no access to the registry | C |

Logs of the API (current and previous container):

```bash
kubectl -n library logs deploy/library-api --tail=50
kubectl -n library logs <pod> --previous --tail=50
```

LogQL: `{namespace="library", app="library-api"} |= "Health check failed"`

### A. Database unreachable

```bash
kubectl -n library get statefulset postgres
kubectl -n library logs postgres-0 --tail=50
kubectl -n library exec postgres-0 -- sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

- `postgres-0` missing or `replicas: 0`: `kubectl -n library scale statefulset/postgres --replicas=1`
- `postgres-0` crashing: see [PostgreSQL does not start](#postgresql-does-not-start)
- `password authentication failed` in the API logs: the Secret and the database disagree.
  Compare `kubectl -n library get secret library-db-credentials -o jsonpath='{.data.POSTGRES_USER}' | base64 -d`
  with the user of the database; re-apply the right Secret, then
  `kubectl -n library rollout restart deployment/library-api`.

The API pods become ready by themselves when the database answers again (the readiness probe runs every 10 s).

### B. CrashLoopBackOff after a deployment

Mitigate first with a rollback to the previous revision:

```bash
kubectl -n library rollout undo deployment/library-api
kubectl -n library rollout status deployment/library-api
```

Then find the bad commit (`rollout history --revision=<n>` shows the image SHA) and fix it in a pull request.

### C. Image cannot be pulled

```bash
kubectl -n library describe pod <pod> | grep -i -A3 "failed to pull"
```

- Tag does not exist: set `newTag` in `k8s/kustomization.yaml` to the SHA of a commit pushed to `main`,
  or roll back (`rollout undo`).
- Private registry: on kind, load the image (`kind load docker-image`, see `k8s/README.md`);
  on another cluster, check the `imagePullSecret`.

### Verify

`LibraryApiUnavailable` resolved, "Ready API pods" = 2 on the dashboard, smoke test OK.

---

## API returns 5xx errors

**Alerts**: `LibraryApiErrorBudgetBurnFast` (critical), `LibraryApiErrorBudgetBurnSlow` (warning).
The API answers, but too many requests end with a 5xx: the error budget of the SLO (99% over
30 days) is being consumed.

### Diagnose

Which routes fail, since when:

```promql
sum by (route, status_code) (rate(http_requests_total{job="library-api", status_code=~"5.."}[5m]))
```

Error logs (Grafana > Explore > Loki):

```logql
{namespace="library", app="library-api"} | json | level >= 50
{namespace="library", app="library-api"} | json | res_statusCode >= 500
```

Did it start with a deployment?

```bash
kubectl -n library rollout history deployment/library-api
kubectl -n library get rs -l app.kubernetes.io/name=library-api -o wide   # creation time of each version
```

| What you see | Likely cause | Action |
|---|---|---|
| Errors started right after a rollout | regression in the new version | rollback (below) |
| `relation "books" does not exist`, `column ... does not exist` | database schema broken or migration not applied | restore the schema (below) |
| `too many clients`, `timeout exceeded when trying to connect` | database saturated | see [API is slow](#api-is-slow) |

### Mitigate

Bad version:

```bash
kubectl -n library rollout undo deployment/library-api
kubectl -n library rollout status deployment/library-api
```

Schema broken (table missing): re-run the schema and seed scripts. `CREATE TABLE IF NOT EXISTS`
does not touch an existing table.

```bash
kubectl -n library exec postgres-0 -- sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/01_init.sql -f /docker-entrypoint-initdb.d/02_seed.sql'
```

### Verify

The 5-minute error ratio on the dashboard drops to 0 within a few minutes; the fast-burn alert
resolves once the 5-minute window is clean. Smoke test OK.

---

## API is slow

**Alert**: `LibraryApiHighLatency` (warning). The p95 latency stays above 500 ms for 5 minutes.

### Diagnose

Dashboard: "Latency percentiles", "CPU by pod", "Memory by pod".

```bash
kubectl -n library top pods            # needs metrics-server; otherwise use the dashboard
kubectl -n library get pods            # restarts? OOMKilled?
```

```promql
# Share of CPU periods throttled for each API pod (limit: 0.5 core). Above ~0.25: CPU-bound
sum by (pod) (rate(container_cpu_cfs_throttled_periods_total{namespace="library", container="api"}[5m]))
/
sum by (pod) (rate(container_cpu_cfs_periods_total{namespace="library", container="api"}[5m]))
```

```logql
{namespace="library", app="library-api"} | json | responseTime > 500
```

| What you see | Likely cause | Action |
|---|---|---|
| CPU at the limit, throttling | traffic higher than the capacity | scale out |
| All routes slow, PostgreSQL CPU high | slow queries / database saturated | check the database |
| Only after a deployment | regression | rollback |

### Mitigate

```bash
# More API capacity
kubectl -n library scale deployment/library-api --replicas=4

# Database: running queries
kubectl -n library exec postgres-0 -- sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT pid, state, now() - query_start AS duration, query FROM pg_stat_activity WHERE state <> '\''idle'\'' ORDER BY duration DESC;"'
```

A manual `scale` is overwritten by the next `kubectl apply -k k8s`: make it permanent in
`k8s/api/deployment.yaml` if needed.

### Verify

p95 back below 500 ms on the dashboard, alert resolved.

---

## PostgreSQL does not start

No alert of its own: it shows up as `LibraryApiUnavailable`.

```bash
kubectl -n library describe pod postgres-0 | grep -A15 Events
kubectl -n library logs postgres-0 --previous --tail=50
kubectl -n library get pvc
```

| What you see | Likely cause | Action |
|---|---|---|
| `Pending`, PVC `Pending` | no storage available | check the StorageClass (`kubectl get sc`) |
| `No space left on device` | volume full | increase `storage` in `k8s/postgres/statefulset.yaml` (if the StorageClass allows expansion) or free space |
| `CreateContainerConfigError` | Secret or ConfigMap missing | `terraform -chdir=infra apply` recreates them |
| `OOMKilled` | memory limit too low | raise the limit in `k8s/postgres/statefulset.yaml` |

Never delete the PVC `data-postgres-0` unless you accept to lose the data.

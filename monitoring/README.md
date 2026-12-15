# Observability

```
monitoring/
├── kustomization.yaml       # kubectl apply -k monitoring
├── servicemonitor.yaml      # Prometheus scrapes GET /metrics on every API pod
├── prometheusrule.yaml      # SLO recording rules + 4 alerts
├── dashboards/
│   └── library-api.json     # Grafana dashboard, loaded through a labelled ConfigMap
└── values/                  # Helm values used by infra/monitoring.tf
    ├── kube-prometheus-stack.yaml
    ├── loki.yaml
    └── alloy.yaml
```

| Signal | Tool | Source |
|---|---|---|
| Metrics | Prometheus | `/metrics` of the API (prom-client): `http_requests_total`, `http_request_duration_seconds`, Node.js runtime; kube-state-metrics; cAdvisor |
| Dashboards | Grafana | `dashboards/library-api.json` |
| Alerts | Prometheus + Alertmanager | `prometheusrule.yaml` |
| Logs | Loki, collected by Alloy | JSON logs written by the API on stdout (pino) |

## Install

The stack (Prometheus, Alertmanager, Grafana, Loki, Alloy) is installed by Terraform
(`enable_monitoring = true`, the default). Then, once the application is deployed:

```bash
export KUBECONFIG=$(terraform -chdir=infra output -raw kubeconfig_path)
kubectl apply -k monitoring
```

## Access

```bash
# Grafana: http://localhost:3000  (user: admin)
terraform -chdir=infra output -raw grafana_admin_password
kubectl -n monitoring port-forward svc/kube-prometheus-stack-grafana 3000:80

# Prometheus: http://localhost:9090  (Status > Targets, Alerts)
kubectl -n monitoring port-forward svc/kube-prometheus-stack-prometheus 9090:9090

# Alertmanager: http://localhost:9093
kubectl -n monitoring port-forward svc/kube-prometheus-stack-alertmanager 9093:9093
```

The **Library API** dashboard is in Grafana under *Dashboards*.

## SLO

| | |
|---|---|
| **SLI** | Share of API requests answered without a 5xx (`/health` and `/metrics` excluded) |
| **SLO** | **99%** over a rolling **30 days** |
| **Error budget** | 1% of the requests, i.e. about 7 h 12 min of full outage per 30 days |
| Secondary objective | p95 latency below 500 ms |

The SLI is pre-computed by recording rules over several windows
(`library:sli_error_ratio:rate5m`, `rate30m`, `rate1h`, `rate6h`, `rate1d`, `rate30d`).
The dashboard shows the 30-day availability and the error budget left.

## Alerts

All alerts are **symptom-based**: they describe what users see, not a cause.

| Alert | Severity | Condition | Meaning |
|---|---|---|---|
| `LibraryApiErrorBudgetBurnFast` | critical | error ratio > 14.4% over 1 h **and** over 5 min, for 2 min | budget gone in ~2 days at this rate: act now |
| `LibraryApiErrorBudgetBurnSlow` | warning | error ratio > 6% over 6 h **and** over 30 min, for 15 min | budget gone in ~5 days: investigate today |
| `LibraryApiHighLatency` | warning | p95 latency > 500 ms for 5 min | the API is slow |
| `LibraryApiUnavailable` | critical | no ready `library-api` pod for 1 min | the API is down for everybody |

The two burn-rate alerts follow the multi-window method of the Google SRE workbook: the long
window proves the problem is significant, the short window makes the alert stop quickly once it
is fixed.

Why `LibraryApiUnavailable` in addition to the error ratio: when the database is unreachable,
`/health` fails, the readiness probe removes every pod from the Service, and requests never
reach the API. No 5xx is counted, so the error-ratio alerts stay silent: the availability alert
covers that case.

### Make an alert fire (demo)

```bash
kubectl -n library port-forward svc/library-api 8080:80 &

# 1. LibraryApiErrorBudgetBurnFast: break the schema, /books then answers 500
kubectl -n library exec postgres-0 -- sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP TABLE books;"'
for i in $(seq 1 1500); do curl -s -o /dev/null localhost:8080/books; sleep 0.1; done
# firing after ~3 minutes. Restore the table:
kubectl -n library exec postgres-0 -- sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/01_init.sql -f /docker-entrypoint-initdb.d/02_seed.sql'

# 2. LibraryApiUnavailable: stop the database, every API pod becomes unready
kubectl -n library scale statefulset/postgres --replicas=0
# firing after ~1.5 minute. Restore:
kubectl -n library scale statefulset/postgres --replicas=1
```

## Log queries (LogQL)

In Grafana: *Explore* > data source **Loki**. Every log line has the labels `namespace`, `pod`,
`container` and `app`. The API writes JSON (pino): `| json` turns its fields into labels.
pino levels: 30 = info, 40 = warn, 50 = error, 60 = fatal.

```logql
# All API logs
{namespace="library", app="library-api"}

# Errors only
{namespace="library", app="library-api"} | json | level >= 50

# Requests answered with a 5xx
{namespace="library", app="library-api"} | json | res_statusCode >= 500

# Slow requests (more than 500 ms)
{namespace="library", app="library-api"} | json | responseTime > 500

# Requests of a given route
{namespace="library", app="library-api"} | json | req_url =~ "/books.*"

# Number of 5xx per pod, per minute
sum by (pod) (count_over_time({namespace="library", app="library-api"} | json | res_statusCode >= 500 [1m]))

# Database errors (pool errors, failed health checks)
{namespace="library", app="library-api"} |= "PostgreSQL" or "Health check failed"

# PostgreSQL logs
{namespace="library", app="postgres"}
```

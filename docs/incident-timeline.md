# Incident timeline: API crash during a database maintenance

| | |
|---|---|
| **Date** | 2026-12-15 |
| **Environment** | local kind cluster provisioned by `infra/` (namespace `library`, full monitoring stack) |
| **Type** | fault injected on purpose (game day), handled with the runbook |
| **Severity** | SEV-2: API unavailable for every user |
| **Impact** | 2 min 37 s without any ready API pod (10:48:44 → 10:51:21) |
| **Alert** | `LibraryApiUnavailable` (critical) |
| **Postmortem** | [`postmortem.md`](postmortem.md) |

All times are CET (UTC+1), taken from the commands' output, Prometheus and Kubernetes.

## Setup

A traffic generator ran inside the cluster for the whole exercise, so that the incident was seen as
users would see it: a `busybox:1.37` pod calling `GET /books` and `GET /books/1` through the
`library-api` Service, about 5 requests per second each (≈ 9.6 req/s measured by Prometheus).

The API ran image `5f6cb2dd5d81f58b792857f3877448dc79c8df32` (current `main`).

## Timeline

| Time | Phase | Event | Evidence |
|---|---|---|---|
| 10:46:33 | setup | Traffic generator started | pod `traffic` |
| 10:48:44 | baseline | 2/2 API pods ready, 9.6 req/s, error ratio 0 | Prometheus |
| **10:48:44** | **fault** | Database maintenance simulated: `kubectl -n library scale statefulset/postgres --replicas=0` | |
| 10:48:49 | impact | **Both API containers crash and restart** (`restartCount` 0 → 1). No API pod is ready: the Service has no endpoint, every request fails | `kubectl get pods` |
| 10:49:14 | detect | `LibraryApiUnavailable` becomes *pending* (condition true, waiting for `for: 1m`) | Prometheus `activeAt` |
| **10:50:47** | **detect** | `LibraryApiUnavailable` **firing**, received by Alertmanager. Incident opened, runbook section *API is down (no ready pod)* followed | Prometheus alerts |
| 10:50:58 | diagnose | `kubectl get pods`: API pods `0/1` with 1 restart each, `postgres-0` absent (StatefulSet at 0) | |
| 10:50:58 | diagnose | `kubectl logs --previous`: the process exited (code 1) on `Unhandled 'error' event` emitted by the `pg` pool (`BoundPool`) after `terminating connection due to administrator command` | container log |
| 10:50:58 | diagnose | Readiness probe failing with `context deadline exceeded`: `/health` hangs instead of answering 503 | `kubectl describe pod` |
| 10:50:58 | diagnose | Loki confirms: `Health check failed`, `getaddrinfo ENOTFOUND postgres` | `{namespace="library", app="library-api"} \|= "Health check failed"` |
| **10:50:58** | **mitigate** | End of maintenance brought forward: `kubectl -n library scale statefulset/postgres --replicas=1` | |
| 10:51:08 | mitigate | `postgres-0` ready | |
| **10:51:21** | **mitigate** | 2/2 API pods ready again, **service restored** | |
| 10:52:16 | mitigate | `LibraryApiUnavailable` resolved | Prometheus |
| **10:52:18** | **fix** | Rolling update to image `ac5e9a046f792423cc11d47c946c7ff10c4c1b2d` (branch `fix/db-pool-error`, PR #11): the pool handles idle-client errors (`pool.on("error")`) | `rollout history`: revision 3, change-cause *incident 2026-12-15: fix pg pool crash* |
| 10:52:50 | fix | Rollout complete, 2/2 pods on the fixed image, no downtime (`maxUnavailable: 0`) | |
| **10:53:02** | **verify** | Same fault replayed: PostgreSQL stopped for 30 s | |
| 10:53:32 | verify | During the outage: both API pods not ready, **0 restart** | `kubectl get pods` |
| 10:53:58 | verify | After the outage: 2/2 pods ready, **0 restart**; the error is now logged (`Unexpected error on idle PostgreSQL client`, level 50) instead of crashing | container log |
| 10:54:58 | verify | 2 ready pods, 9.6 req/s, 0 5xx/s, no Library alert firing | Prometheus |
| **10:54:58** | **all-clear** | Service nominal, fix verified. Incident closed | |

## Key durations

| Metric | Value |
|---|---|
| Time to detect (fault → alert firing) | 2 min 03 s |
| Time to mitigate (fault → service restored) | 2 min 37 s |
| Time to fix (fault → fix deployed) | 4 min 06 s |
| Total duration (fault → all-clear) | 6 min 14 s |
| Error budget consumed (2 min 37 s of a 432 min monthly budget) | ≈ 0.6% |

Note: the `LibraryApiErrorBudgetBurnSlow` *pending* state visible at 10:50:47 came from an alert test
run earlier that morning (10:40, `DROP TABLE` scenario of `monitoring/README.md`). It is not related
to this incident and never fired.

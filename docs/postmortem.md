# Postmortem: API crash during a database maintenance

| | |
|---|---|
| **Date** | 2026-12-15 |
| **Status** | Closed, actions in progress |
| **Severity** | SEV-2 |
| **Duration** | 2 min 37 s of full unavailability, 6 min 14 s from fault to all-clear |
| **Detailed timeline** | [`incident-timeline.md`](incident-timeline.md) |

This postmortem is **blameless**: it looks at how the system and our process allowed the problem,
not at who wrote which line. Everybody acted with the information they had at the time.

## Summary

During a simulated database maintenance (PostgreSQL stopped), both API pods **crashed** instead of
simply reporting the database as unavailable. The process exited on an unhandled `error` event
emitted by the PostgreSQL connection pool when the server closed its idle connections.

The API was unavailable for 2 min 37 s. The `LibraryApiUnavailable` alert detected it after 2 min 03 s.
The service came back once the database was restarted, and a fix (handling the pool's `error` event)
was deployed with a rolling update without downtime. The same fault, replayed after the fix, no longer
crashed the API.

## Impact

- **Users**: 100% of the requests failed between 10:48:44 and 10:51:21 (no ready pod behind the Service).
  At the baseline rate of the in-cluster traffic generator (9.6 req/s), about 1,500 requests failed.
- **SLO**: 2 min 37 s out of the 432 min monthly error budget (99% over 30 days): ≈ 0.6% consumed.
- **Data**: none lost. The database volume (PVC) was kept.

Part of the outage was expected: the database is a single instance, so stopping it makes the API
unable to serve `/books`. What was **not** expected is the crash of the API processes.
In a real maintenance, the crash would also have:

- restarted the containers, losing in-flight requests and slowing the recovery (a crash loop backs off
  up to 5 minutes between restarts);
- hidden the real cause behind a misleading "API crashed" signal.

## Detection

- `LibraryApiUnavailable` (no ready `library-api` pod for 1 minute) fired 2 min 03 s after the fault.
  The `for: 1m` delay is intentional, to avoid paging on a short rollout hiccup.
- The **error-ratio (SLO) alerts did not fire**, and the SLI stayed at 100%: requests never reached the API
  (no ready endpoint), so the API never counted them. Our SLI is measured inside the application and is
  blind to this kind of outage. Only the availability alert covered it.
- The container restart was visible in `kubectl get pods`, but no alert covers API restarts.

## Root cause: 5 whys

1. **Why was the API unavailable?** No API pod was ready: the database was down, and both API
   processes had crashed and restarted.
2. **Why did the API processes crash?** When PostgreSQL shut down, it terminated the idle connections
   kept by the `pg` connection pool. The pool emitted an `error` event, nothing listened to it, and an
   unhandled `error` event makes Node.js exit.
3. **Why was there no listener?** The database access code (`app/src/db.ts`) only covered the normal
   path. The `pg` documentation asks for an `error` handler on the pool, but nothing in our process
   (checklist, lint rule, review guideline) points to it.
4. **Why was it not caught before production?** The unit tests only cover input validation. No test,
   neither locally nor in the CI, runs the API against a database that goes away.
5. **Why is there no such test?** Our quality gates (lint, unit tests, scans, smoke test in the ephemeral
   environment) only check the **happy path**. Failure scenarios of dependencies were never part of the
   definition of done, although Kubernetes, the probes and the alerts were designed for them.

**Root cause (systemic)**: the pipeline validates that the application works when everything is up,
never how it behaves when a dependency fails. A crash on the first database error could reach `main`.

### Contributing factors

- **`/health` hangs instead of failing fast.** The pool has no connection timeout, so during the outage
  `/health` did not answer before the probe's 3 s timeout (`context deadline exceeded`). It worked here
  (the probe fails either way), but it holds connections and hides the real error.
- **Single database instance, no maintenance procedure.** Stopping the database is a full outage.
- **SLI measured server-side only**, see *Detection*.

## What went well

- The availability alert fired as designed and pointed to the right runbook section.
- The runbook led to the cause in about 10 seconds: `kubectl logs --previous` showed the stack trace.
- Kubernetes restarted the crashed processes, and the pods recovered alone once the database was back.
- The fix was already written and tested (PR #11). It was deployed in 32 s with no downtime
  (`maxUnavailable: 0`), and the change is traceable in `rollout history` (revision 3, commit SHA).
- Centralized logs (Loki) confirmed the diagnosis without connecting to the pods.

## What went wrong

- The API crashed on a routine event (a database restart).
- The SLO dashboard and alerts did not see the outage.
- No alert on container restarts.

## Action items

| # | Action | Type | Owner | Deadline | Status |
|---|---|---|---|---|---|
| 1 | Handle `error` events of the PostgreSQL pool and test it (PR #11) | fix | Stive-L | 2026-12-15 | Done |
| 2 | CI resilience test: in the ephemeral environment, stop PostgreSQL for 30 s and fail the pipeline if an API container restarts or does not become ready again | prevent | Stive-L | 2026-12-19 | To do |
| 3 | Set `connectionTimeoutMillis` and a query timeout on the pool so that `/health` answers 503 within 2 s when the database is down | mitigate | chealeanpenhchakrith | 2026-12-19 | To do |
| 4 | Alert on API container restarts (`increase(kube_pod_container_status_restarts_total{namespace="library", container="api"}[10m]) > 0`) and add a restarts panel to the dashboard | detect | Stive-L | 2026-12-19 | To do |
| 5 | Measure availability from outside the API (blackbox exporter probing the Service) and include it in the SLI, so that requests that never reach a pod count as errors | detect | chealeanpenhchakrith | 2026-12-22 | To do |
| 6 | Add "dependency failure behaviour" to the pull request checklist (what happens if the database is down?) | process | chealeanpenhchakrith | 2026-12-19 | To do |
| 7 | Write a database maintenance procedure in the runbook, and evaluate PostgreSQL high availability (for example the CloudNativePG operator with 2 instances) | prevent | Stive-L | 2027-01-08 | To do |

## Lessons learned

- Readiness and liveness probes only protect us if the process survives the failure: resilience starts
  in the application code.
- An SLI measured by the application cannot see the requests that never reach it. Availability has to
  be measured from the user's side as well.
- Injecting a fault on purpose, in a controlled environment, found a bug that every test had missed:
  this exercise should be repeated after each significant change.

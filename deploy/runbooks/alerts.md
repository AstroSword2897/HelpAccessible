# Alert runbook

Every alert in `deploy/observability/prometheus-rules.yml` links here through its `runbook_url`, which ends with the
lower-cased alert name (a heading below). `scripts/check-alert-rules.test.ts` fails when an alert has no `for:`, no
`runbook_url`, or a URL whose section is missing here.

Each section says what the alert means, what to check first, what to do, and the owner role (roles are mapped to
people by the owner: `docs/observability/metric-registry.md` §4). "Proposed" thresholds wait for the owner's
confirmation. General on-call steps: [docs/runbooks/on-call.md](../../docs/runbooks/on-call.md).

**Always first:** if the alert can affect a child (Talk, crisis, instructional safety, deletion), confirm the child-facing
behaviour before tuning anything. Missing data is never read as healthy.

---

## HTTP

## highhttperrorrate
**Means:** more than 5% of HTTP requests answered 5xx for 5 minutes.
**Check:** which `http_route` carries the 5xx (Grafana "AuXel API"); recent deploy; Postgres and Redis reachability; `/ready`.
**Act:** roll back a bad release ([behavior-deploy-rollback.md](behavior-deploy-rollback.md), [rollback.md](rollback.md)); if one dependency is down, follow its section. Talk keeps working offline (S5-2), but taps queue on tablets until it recovers.
**Owner:** on-call.

## highhttplatency
**Means:** p95 request latency above 2 s for 5 minutes.
**Check:** slowest routes, Postgres connection pool (`auxel_db_client_connection_pending_requests`), event-loop delay, behaviour pipeline cache-miss latency.
**Act:** shed the slow caller or scale; roll back if a release caused it.
**Owner:** on-call.

## Outbox (domain events to Redis)

## outboxqueuegrowth
**Means:** more than 100 eligible outbox rows waiting for 10 minutes.
**Check:** `OutboxPublishFailures`, `RedisPublisherUnreachable`, relay logs (`event_type=outbox_relay`).
**Act:** restore Redis or the relay; rows are retried, not lost.
**Owner:** on-call.

## outboxpublishfailures
**Means:** outbox publishes keep failing.
**Check:** Redis reachability and auth from the app; relay logs.
**Act:** fix Redis; the relay retries up to its maximum attempts, then marks rows stuck (`OutboxStuck`).
**Owner:** on-call.

## outboxstuck
**Means:** rows reached the maximum attempts and are no longer retried.
**Check:** `outbox_events` rows with `attempt_count >= max`; the last error in the relay logs.
**Act:** fix the cause, then reset `attempt_count` for those rows in a reviewed change (never delete them).
**Owner:** on-call.

## outboxrelaysilent
**Means:** Redis answers the relay's PING but no relay batch ran for 10 minutes.
**Check:** the relay loop in the app logs; process health; an exception that stopped the interval.
**Act:** restart the app instance; open an incident if it recurs.
**Owner:** on-call.

## redispublisherunreachable
**Means:** the outbox relay's own Redis client fails PING. Not proof that all of Redis is down.
**Check:** `REDIS_URL`, TLS settings (B4), network from the app.
**Act:** fix the client configuration or Redis; escalate to infrastructure only once a full outage is confirmed.
**Owner:** on-call.

## outboxoldestagehigh
**Means:** the oldest waiting outbox row is over 10 minutes old (proposed threshold), even if the queue is short.
**Check:** as `OutboxPublishFailures`; a single poison row that keeps failing.
**Act:** fix the cause; for one poison row, follow `outboxstuck`.
**Owner:** on-call.

## outboxoldestagecritical
**Means:** domain events have not reached Redis for over an hour (proposed threshold).
**Check:** as above; whether consumers (crisis, analytics) are missing events.
**Act:** treat as an incident; restore publishing; the backlog drains in order.
**Owner:** on-call.

## Crisis

## crisisevalerrors
**Means:** `crisis.evaluate` spans report errors (needs span metrics).
**Check:** server error logs for the evaluation; `CrisisEvaluationFailing`.
**Act:** as `crisisevaluationfailing`.
**Owner:** on-call.

## crisisevaluationssilent
**Means:** the crisis engine did not evaluate for 6 hours while the API served traffic. Silent looks the same as calm.
**Check:** the 6-hourly sweep and ABC-create wiring (`server/crisisEngine.ts`); the scheduler in `server/index.ts`.
**Act:** restore evaluation; review the window for missed events and run the sweep by hand.
**Owner:** on-call (safety).

## crisisalertdeliveryfailedpermanent
**Means:** a crisis alert email failed on every retry, so a caregiver or therapist may not know a crisis fired.
**Check:** `crisis_alert_deliveries` rows with status `failed_permanent`; the mail provider; the caregiver still sees the in-app banner.
**Act:** reach the recipient another way now; then fix the mail route. Spec: [docs/crisis/CRISIS_BANNER_V1.md](../../docs/crisis/CRISIS_BANNER_V1.md).
**Owner:** on-call (safety).

## crisisevaluationfailing
**Means:** `crisis.evaluate` threw, so a crisis may go undetected for that child.
**Check:** the error log line for the evaluation (no child data is logged); recent deploys.
**Act:** fix or roll back; re-run the evaluation sweep once fixed.
**Owner:** on-call (safety).

## crisisevaltruncatedinput
**Means:** crisis evaluation ran on truncated pipeline input. Truncation does not suppress crisis.
**Check:** event counts per child (`scripts/profile-behavior-event-counts.sql`).
**Act:** raise `BEHAVIOR_PIPELINE_MAX_EVENTS` within its bounds. Background: [docs/BEHAVIOR_CRISIS_COUPLING_DEBT.md](../../docs/BEHAVIOR_CRISIS_COUPLING_DEBT.md).
**Owner:** BLM code owner.

## crisisjobfailing
**Means:** a crisis background job threw: the sweep (6-hourly crisis check), the email retry, the reminder, or the delivery repair. Until it is fixed, crises may go undetected or their emails may not go out.
**Check:** the `crisis_job_failed` log lines (`job` names which one, `err` the reason); the database; recent deploys. `auxel_crisis_job_runs_total{outcome="error"}` by `crisis_job` shows which job.
**Act:** fix or roll back. The jobs run again on their own timers, so nothing needs replaying once they succeed; check open alerts on the dashboard banner in the meantime. Spec: [docs/backlog/D19-crisis-delivery-remainder.md](../../docs/backlog/D19-crisis-delivery-remainder.md).
**Owner:** on-call (safety).

## crisisemailretrysilent
**Means:** the email retry job (every 5 minutes) has not run for 30 minutes while the API is serving, so failed crisis emails and reminders are not retried and missing delivery records are not repaired.
**Check:** that the server process is up and its timers run (the job runs in every app instance); `auxel_crisis_job_runs_total{crisis_job="email_retry"}`; the `crisis_job_failed` logs.
**Act:** restart or roll back the app. Failed emails are picked up again on the first run after that; unacknowledged alerts from the last 24 hours get their missing records back from the repair pass.
**Owner:** on-call (safety).

## crisisdeliveryrowfailed
**Means:** a crisis alert's delivery record could not be written for one recipient (logged as `crisis_delivery_row_failed` with the event and recipient ids, never an address). The other recipients were still handled.
**Check:** database health and errors at that time; the repair pass recreates the missing records for unacknowledged alerts from the last 24 hours within 5 minutes, and sends the first email for any email record it creates.
**Act:** if it keeps firing, fix the database first. For an alert older than 24 hours or already acknowledged, check `crisis_alert_deliveries` for that event by hand and reach the recipient another way.
**Owner:** on-call (safety).

## Adaptive and instructional safety

## adaptivesnapshotconflicts
**Means:** sustained conflicts writing `adaptive_state_current`.
**Check:** a write path that bypasses `pg_advisory_xact_lock(childId)`; concurrent tablet flushes.
**Act:** fix the path; the conflicts are retried, not lost.
**Owner:** on-call.

## adaptivereducerstalled
**Means:** adaptive events arrive but no snapshot was written for 30 minutes, so tablets keep a stale contract.
**Check:** the reducer and the instructional commit path; errors in the logs.
**Act:** restore the reducer; Talk is unaffected.
**Owner:** on-call.

## instructionalsafetycriticalapplied
**Means:** a safety-critical landscape was committed.
**Check:** the decision and its dual review.
**Act:** follow [docs/runbooks/instructional-safety-critical-halt.md](../../docs/runbooks/instructional-safety-critical-halt.md).
**Owner:** BLM code owner.

## instructionalsafetycriticalhaltactive
**Means:** the critical halt is engaged; instructional commits are refused.
**Check:** why it was engaged.
**Act:** follow [docs/runbooks/instructional-safety-critical-halt.md](../../docs/runbooks/instructional-safety-critical-halt.md).
**Owner:** BLM code owner.

## instructionaladverselandscapeflip
**Means:** an applied landscape was reversed after an adverse outcome check. Treat it as a child-impact event.
**Check:** the child, the decision, and whether the reversal reached the tablet.
**Act:** confirm the tablet shows the reversed state; record the incident.
**Owner:** BLM code owner.

## instructionaltalkinvariantreject
**Means:** something keeps proposing a landscape that would remove Talk. The invariant holds.
**Check:** the caller generating the candidates.
**Act:** fix the caller; never relax the invariant.
**Owner:** BLM code owner.

## instructionalchoicefloorreject
**Means:** repeated candidates below the choice floor.
**Check:** policy inputs and profile complexity.
**Act:** fix the inputs.
**Owner:** BLM code owner.

## instructionalpilothaltactive
**Means:** the pilot halt is engaged for at least one cohort.
**Check:** the cohort and the reason.
**Act:** follow [docs/runbooks/instructional-pilot-halt.md](../../docs/runbooks/instructional-pilot-halt.md).
**Owner:** BLM code owner.

## Telemetry pipeline

## otelexporterfailures
**Means:** the collector cannot export spans or metrics to a backend.
**Check:** collector logs; Tempo, Loki, Prometheus reachability.
**Act:** restore the backend. Until then other alerts may be blind.
**Owner:** on-call.

## auxelappmetricsabsent
**Means:** the collector is up but domain counters are missing, so the engine alerts cannot fire.
**Check:** `OTEL_EXPORTER_OTLP_ENDPOINT` on the app; a collector restart (clears within one scrape after 15 minutes).
**Act:** fix the export; escalate if it does not clear.
**Owner:** on-call.

## Behaviour pipeline

Detail for this group: [docs/runbooks/behavior-pipeline-alerts.md](../../docs/runbooks/behavior-pipeline-alerts.md).

## behaviorpipelineerrorrate
**Means:** compute exceptions above 5% of pipeline runs. **Check:** error logs by stage. **Act:** fix or roll back. **Owner:** BLM code owner.

## behaviorpipelinelatencyhigh
**Means:** cache-miss p95 above 2.5 s. **Check:** `BEHAVIOR_WINDOW_LOADER`, `BEHAVIOR_PIPELINE_MAX_EVENTS`, `idx_behavior_events_child_occurred_id`. **Act:** fix the slow stage. **Owner:** BLM code owner.

## behaviorcachehitratiolow
**Means:** cache hit ratio below 50%. **Check:** `behavior_data_revision` churn, `PIPELINE_CACHE_TTL_SEC`, Redis SCAN invalidation. **Act:** tune. **Owner:** on-call.

## behavioreventstruncatedelevated
**Means:** pipeline loads are truncating (ranking unchanged). **Check:** per-child event counts. **Act:** raise `BEHAVIOR_PIPELINE_MAX_EVENTS` within 500–15000. **Owner:** BLM code owner.

## behaviorshadowloaderdiff
**Means:** the shadow window loader disagrees with the legacy loader. **Check:** pattern sets and top-3 intervention ids. **Act:** keep `BEHAVIOR_WINDOW_LOADER` off active ([behavior-window-loader.md](../../docs/runbooks/behavior-window-loader.md)). **Owner:** BLM code owner.

## behaviorcacheredisunavailable
**Means:** the pipeline's Redis cache is failing; requests recompute. **Check:** `REDIS_URL`, SCAN load. **Act:** fix Redis. **Owner:** on-call.

## behaviorapplyduplicatespike
**Means:** more than 30% of care-plan applies are duplicates. **Check:** client UUID generation in `useApplyCarePlanRecommendations` vs real double submits. **Act:** fix the client if keys collide; 409 for the same key is expected. **Owner:** BLM code owner.

## Voice

Detail: [docs/runbooks/tts-failure-alerts.md](../../docs/runbooks/tts-failure-alerts.md). Talk never waits on voice: the tablet falls back to device speech.

## voiceservicedown
**Means:** the voice worker cannot be scraped for 2 minutes. **Check:** the container; the model host. **Act:** restart; device speech covers Talk meanwhile. **Owner:** on-call.

## voicehigherrorrate
**Means:** more than 5% of voice requests fail. **Check:** worker logs, model load. **Act:** fix or restart. **Owner:** on-call.

## voiceslowtimetofirstaudio
**Means:** p95 time to first audio above 5 s. **Check:** accelerator load, queueing. **Act:** scale or shed. **Owner:** on-call.

## voiceinferenceslowerthanrealtime
**Means:** real-time factor p95 above 2. **Check:** accelerator saturation and queueing. **Act:** scale. **Owner:** on-call.

## voicemodeloperationerrors
**Means:** conditioning or synthesis keeps failing. **Check:** model files and memory. **Act:** reload the model or roll back. **Owner:** on-call.

## Synthetics

## syntheticcriticalworkflowfailing
**Means:** a critical synthetic journey failed at least twice. **Check:** "AuXel Synthetics" and Loki `{service="auxel-synthetics"}`. **Act:** reproduce by hand; treat as an outage of that journey until disproved. **Owner:** release manager.

## syntheticauthfailurerate
**Means:** more than half of synthetic runs are BLOCKED (captcha, password, provisioner). **Check:** the synthetic accounts and provisioner. **Act:** fix the accounts; BLOCKED is never reported as passed. **Owner:** release manager.

## syntheticfailrateelevated
**Means:** more than 10% of synthetic runs fail. **Check:** which workflows. **Act:** triage per workflow. **Owner:** release manager.

## syntheticlatencyregression
**Means:** p95 journey duration above 30 s. **Check:** `/ready`, tablet and API 5xx during runs. **Act:** find the slow step. **Owner:** release manager.

## syntheticrunnersilent
**Means:** runs stopped for 20 minutes after running in the last 2 hours. **Check:** the synthetics workflow in GitHub Actions. **Act:** restart the runner. **Owner:** release manager.

## Playtime (off in V1; kept for when it is enabled)

Detail: [docs/runbooks/playtime-visual-rollback.md](../../docs/runbooks/playtime-visual-rollback.md).

## playtimeinteractivelatencyhigh
**Means:** time-to-interactive p95 above 4 s for households. **Act:** set `LAP_ILLUSTRATED_WORLD_PERCENT=0` and triage. **Owner:** on-call.

## playtimelowfpsratio
**Means:** more than 15% of frames below 30 fps. **Act:** set `LAP_ILLUSTRATED_WORLD_PERCENT=0` and triage. **Owner:** on-call.

## playtimethemeresolutionfallbacks
**Means:** children may see the wrong world. **Check:** theme-resolution API and storage. **Act:** fix the lookup. **Owner:** on-call.

## playtimerumsilent
**Means:** RUM samples stopped; no numbers means no rollout. **Act:** set `LAP_ILLUSTRATED_WORLD_PERCENT=0`. **Owner:** on-call.

## Child mode

## childmodeblockedspike
**Means:** locked child tablets keep hitting caregiver routes (403 `CHILD_MODE_LOCKED` above 0.2/s).
**Check:** whether a child-facing action is wrongly blocked (for example the safety signal) before assuming misuse.
**Act:** follow [docs/runbooks/child-mode-incident.md](../../docs/runbooks/child-mode-incident.md).
**Owner:** security owner.

## Talk

## talkmetricsabsent
**Means:** tablets are posting Talk taps or session logs, but the Talk metrics do not exist, so Talk failures would be invisible.
**Check:** the Talk metrics middleware (`server/observability/talkMetrics.ts`, wired in `registerSessionTabletRoutes.ts`) and the collector's metrics pipeline.
**Act:** restore the metrics; until then watch Talk 5xx in "AuXel API".
**Owner:** on-call.

## talkserverfailures
**Means:** more than 5% of Talk requests fail on the server (proposed threshold). Tablets keep the taps queued (S5-1), but they are not saved.
**Check:** Postgres and Redis reachability; the error logs for the tablet and session-log routes.
**Act:** treat as an incident; restore the store; the tablets replay their queues when it recovers.
**Owner:** on-call.

## Privacy and data lifecycle

## quarantineprohibiteduse
**Means:** a consumer read a quarantined (routine-generated) trial that must never be replayed or counted. Must stay 0 (S5-3).
**Check:** the `consumer` label; the code path that read it.
**Act:** stop the consumer (flag off or roll back); list affected records; the owner decides remediation.
**Owner:** privacy owner.

## telemetryunkeyedhash
**Means:** an id was hashed with the public placeholder key, so it is reversible. Must stay 0 (OBS-1 §2.5).
**Check:** `TELEMETRY_HASH_SECRET` on every process.
**Act:** set the secret and restart; treat telemetry exported since the first increment as holding reversible ids (purge per retention).
**Owner:** privacy owner.

## deletionpendingtoolong
**Means:** a stored object or voice embedding of a deleted account still waits for its hourly sweeper after a day (proposed).
**Check:** `pending_object_deletions` / `pending_voice_deletions` errors; object store and voice-service reachability.
**Act:** fix the store; the sweeper retries. Restore interplay: [account-deletion-restore.md](account-deletion-restore.md).
**Owner:** privacy owner.

## deletionpendingcritical
**Means:** a deleted family's object or voice embedding still exists after a week (proposed).
**Check:** as above.
**Act:** delete it by hand with a reviewed change and record it; open an incident.
**Owner:** privacy owner.

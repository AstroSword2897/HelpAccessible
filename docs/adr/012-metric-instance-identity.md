# ADR 012: Metric instance identity

**Status:** Proposed
**Date:** 2026-10-06
**Deciders:** Architecture / Infrastructure (pending human acceptance)

## Context

Every AuXel app process exported telemetry with the same resource attributes: `service.name=auxel`, a
version and an environment. Nothing identified the process.

- The collector's Prometheus exporter keys a series on type, scope, name, attributes, `job`
  (`service.name`) and `instance` (`service.instance.id`). It keeps the newest data point per key. So two
  processes exporting the same metric overwrite each other.
  - Measured locally: otelcol-contrib 0.114.0 and Prometheus 3.15, two processes counting 1/s and 5/s.
  - Prometheus stored one process only: 1.0/s reported for a true 6.0/s, with no counter resets to give it
    away.
  - With other scrape timing, the stored value alternates instead and rates inflate.
- The production build bundles `server/instrumentation.ts` twice (the `--import` preload and a copy inside
  `dist/index.cjs`). The SIGTERM handler's `import("./instrumentation")` loaded the copy, which started a
  second NodeSDK. The preloaded SDK was never flushed.
  - Measured: two `[otel] started` lines, and 7 requests made just before SIGTERM never reached the
    collector.
- `deployment.environment` read `NODE_ENV` first, which the build inlines as `production`.
  `service.version` was the never-bumped `1.0.0`. Staging and production on one collector couldn't be told
  apart.
- How many app replicas will run, and whether deploys will be rolling, is still open
  (`ARCHITECTURE_NOTES.md:380`). The docs and code already assume more than one instance is possible
  ("replicas share counters", cross-instance idempotency, `SKIP LOCKED` relays).

## Decision

1. **One SDK per process.** The SDK lives on `globalThis` under `Symbol.for("auxel.otel.sdk")`, shared
   by every bundled copy of the module. Starting again is a no-op, and shutdown from any copy flushes the
   one SDK.
2. **`service.instance.id` on every process.** It comes from `OTEL_SERVICE_INSTANCE_ID` when the
   deployment sets it, otherwise from a new UUID per process start (allowed by the OTel semantic
   conventions). In Prometheus it is `exported_instance`.
3. **`deployment.environment`** comes from `DEPLOYMENT_ENVIRONMENT` first, then `NODE_ENV`.
   **`service.version`** is the build's commit SHA, the same `release` that `/health` reports
   (`SERVICE_VERSION` overrides it).
4. **Every `auxel_*` alert and dashboard query aggregates explicitly**, so it means the same with one
   instance or many. The rules are in `docs/OBSERVABILITY.md` ("Instance identity and query rules"):
   - counters are summed;
   - gauges for shared state use `max`;
   - per-process health uses `by (exported_instance)`;
   - joins use `on()`.
5. **No collector change.** `resource_to_telemetry_conversion` stays off. It would turn host and process
   attributes into labels on every series. Environment and version are read from `auxel_target_info`.

## Consequences

- **Correctness is independent of replica count:** with one instance every rewritten query returns what
  it did before. The promtool tests assert 1-instance and 2-instance behaviour
  (`deploy/observability/tests/instance-aggregation-rules.test.yml`).
- **Series cost:** each process start adds a fresh series set, about 175 for an idle app process. The
  collector drops a stopped instance's series 5 minutes after its last export, and Prometheus keeps them
  in its head block for a few hours.
- **No change to app behaviour.** Telemetry resource attributes and the shutdown flush are the only
  changes.

## Open (decisions for owners)

- **Replica count and rollout model** (D-A). Owner: architecture / infrastructure.
- **Stable instance id source in deployed environments** (D-C): pod name, container id, or the per-start
  UUID. It depends on the hosting target, which isn't chosen. Until then, the per-start UUID applies.
- **Whether `reusePort` stays on for Linux** (D-D, `server/index.ts:240-242`): it lets an accidental second
  instance on one host share the port silently. Owner: infrastructure.

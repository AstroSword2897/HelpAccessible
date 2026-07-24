# Contributing to AuXel

## Documentation Sync Requirements

Architecture documentation must describe the **current** system, not historical bugs or superseded designs.

Update **[ARCHITECTURE.md](./ARCHITECTURE.md)** (and related docs under `docs/` when claims live there) in the **same PR** when you change any of:

- Core services / application adapters (`server/*`)
- Data models / migrations (`shared/schema.ts`, `migrations/`)
- API contracts or handlers (`shared/routes.ts`, `server/routes*`)
- Event flows (outbox, Redis Streams, dual-path consumers)
- Adaptive / behavior engines (`shared/adaptive/*`, `shared/behavior/*`)
- ML / voice pipelines (`voice-service/`, voice proxy)
- Infrastructure or deployment assumptions (Redis, object store, email, Compose)

### Rules of thumb

- Prefer **current behavior** + explicit **🚧 planned** markers for unfinished work.
- Do **not** leave resolved bugs as “Known limits.”
- If a limitation is still real, say so and point at the code path.
- Dual-path / Phase 6 and similar roadmap items stay marked **unshipped** until consumers exist — see [`docs/EVENTS.md`](./docs/EVENTS.md).

### PR checklist

Use the repo PR template (or at minimum include):

- [ ] Architecture / docs updated if this PR changes system behavior (or N/A with reason)

Behavior-engine PRs also use [`.github/PULL_REQUEST_TEMPLATE/behavior-engine.md`](./.github/PULL_REQUEST_TEMPLATE/behavior-engine.md).

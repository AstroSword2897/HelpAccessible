# ADR 011: Multimodal foundation (AUX-127) — RFC only

**Status:** Proposed (E0_PROPOSAL)  
**Date:** 2026-09-14  
**Deciders:** Architecture / Product (pending human acceptance)  

## Context

Ticket Reality Roadmap P7. Playtime/AAC and assessment extraction provide prerequisites for a future multimodal (voice↔symbol) foundation. This document is an RFC only — **no multimodal product implementation** is authorized by accepting this draft.

## Scope

- Voice ↔ symbol joint representations for AAC and communication support
- Shared embeddings / retrieval interfaces across `aac-service`, `inference-service`, and `voice-service`
- Explicit consent, minimization, and opt-out for any future audio/video capture

## Dependencies

| Dependency | Classification | Evidence / owner |
|------------|----------------|------------------|
| `aac-service` | `EXISTS — evidence linked` | `aac-service/`; `docs/AAC_DUAL_RUN.md` |
| `inference-service` | `EXISTS — evidence linked` | `inference-service/` (repo) |
| `voice-service` | `EXISTS — evidence linked` | voice TTS/proxy paths in monolith + voice-service if present |
| assessment-service cutover | `PLANNED — owner/ticket linked` | AUX-80/85; P3a scaffold; P3b soak |
| AAC dual-run exit | `PLANNED — owner/ticket linked` | AUX-77; P4b |
| Multimodal data retention policy | `UNKNOWN — decision required` | Legal / privacy |

## Non-goals

- Implementing multimodal capture, training, or client UX in this ADR’s Done criteria
- Marking AUX-127 Linear Done
- New public unauthenticated multimodal APIs
- Inferring emotion/compliance from multimodal signals
- Collecting biometric-like or child communication media without explicit design + approval

## Prerequisites

- P3a `CODE_READY` and P4a `CODE_READY` (or written waiver in `docs/TICKET_REALITY.md`)
- Behavior-blind Playtime isolation remains intact
- Assessment Invariant A/B and AuthZ remediations remain green

## Privacy & Auth

- Consent, minimization, retention/deletion, uncertainty communication, opt-out
- On-device vs server processing must be an explicit decision (currently `UNKNOWN`)
- No assumption that audio/video/sensor/child communication data may be retained

## Decision

Defer implementation. Keep AUX-127 Epic **open**. Next eng step after P3b/P4b ops progress: detailed design RFC with threat model — still not product Done.

## Explicit non-claims

This ADR does not claim human acceptance, production readiness, or multimodal feature delivery.

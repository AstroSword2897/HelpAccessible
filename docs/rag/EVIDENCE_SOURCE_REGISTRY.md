# Evidence source registry

The production source registry is the `rag_sources` table. This document defines how to interpret it; it is not a
substitute for the live records. The repository currently contains **no claim that any external source has been
licensed, professionally reviewed, or approved for production**.

## Required record

Each source must identify its stable source id, title, publisher, canonical URL, licence, permission status,
permission evidence, perspective, and next review date. `permission_status = granted` is invalid without a
non-empty `permission_ref`. Retrieval also excludes any source whose review date has passed.

The `perspective` field records whether the source is organizational, professional, or autistic-led. It supports
coverage review; it is not a quality score. Source quality, population, age range, limitations, publication date,
and safety considerations belong in the review record and passage metadata, not in an implied publisher ranking.

## Registration workflow

1. Verify the exact work and version, its reuse terms, and whether AuXel may store and display excerpts.
2. Save the permission or licence evidence outside the repository and put its durable reference in
   `permissionRef`. Never put private correspondence or credentials in source control.
3. Set the initial review date no more than 12 months away.
4. Register the JSON record with `npm run rag:ingest -- register <source.json>`.
5. Independently review proposed passage tags before any become retrievable.

Autism Speaks and every other named organization go through this same process. A familiar publisher name is not
permission, evidence quality, or professional approval.

## Current status

Run a database inventory to produce the actual current list. If the table is empty, AuXel correctly returns E3 (no
source evidence) rather than filling the gap with generated claims. Do not populate this document with hypothetical
approved sources.

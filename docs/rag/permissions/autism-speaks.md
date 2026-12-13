# Autism Speaks content permission (D6)

**Status:** Granted. Recorded 2026-12-12 as the owner's decision.
**Supersedes:** the "No permission is recorded" position in ADR-015 and the D6 open item.

## The grant
| Field | Value |
|---|---|
| Date | 2026-10-19 |
| From | Autism Speaks, Autism Response Team (signed by the team's manager) |
| Channel | Email, subject "RE: Contact us form submission", replying to the owner's request sent through the Autism Speaks contact form |
| Reply (verbatim) | "As long as the articles are properly cited, you are welcome to refer to them." |
| Condition | The articles are properly cited |
| Fees | None raised |
| Artifact | The owner's request and the reply together. Both are held by the owner, not in this repository. |

## What was asked
In the request, the owner asked for permission to cite Autism Speaks articles in an evidence search database.
The request listed what that involves:
- storing the cited articles;
- structuring them into searchable pieces;
- manually tagging them;
- displaying related material to parents;
- referring to the source with citations.

It asked about both the free pilot and a possible future commercial version, and about any licensing fees. It
also said no article would be added before permission was given.

## Owner's decision on scope
The reply answers the request as it was asked. On that basis the owner records that the permission covers every
use listed above, for both the pilot and a commercial version, on the condition that articles are properly cited.

## What still applies
Getting permission doesn't skip any other control. Each Autism Speaks article still goes through
[content-policy.md](../content-policy.md):
- it is registered individually in the source registry, with `permissionStatus: "granted"` and the reference
  below;
- it is ingested offline from a copy the owner obtained;
- passages are original text, never generated summaries;
- every tag and claim stays `proposed` until a qualified reviewer approves it;
- each source has a `reviewDue` date, and the registry stops showing a source once that date passes;
- RAG stays off in production until the V1 gate (A-7, EVD-01) is met.

Source evidence is never hard-coded (ADR-015). It reaches caregivers only through the RAG E1–E3 path.

## Meeting the citation condition
Today the evidence card shows the source title (linked to the URL), the section and the publication date. It
doesn't show the publisher. **Before any Autism Speaks passage is shown, the card should name the publisher**, so
every passage reads as attributed to Autism Speaks. This needs a `sourcePublisher` field on the evidence record.
`rag_sources.publisher` already exists. Tracked as follow-up F-1 below.

## How to register an article
One file per article, alongside the corpus (`docs/rag/corpus/<sourceId>.source.json`):

```json
{
  "sourceId": "autism-speaks-<article-slug>",
  "title": "<article title as published>",
  "publisher": "Autism Speaks",
  "url": "https://www.autismspeaks.org/<article-path>",
  "licence": "Used with written permission from Autism Speaks; citation required",
  "permissionStatus": "granted",
  "permissionRef": "Autism Speaks Autism Response Team email, 2026-10-19, 'RE: Contact us form submission', replying to the owner's request (storage, chunking, tagging, display and citation; pilot and commercial). Condition: proper citation. Held by the owner. Record: docs/rag/permissions/autism-speaks.md",
  "perspective": "organizational",
  "reviewDue": "2027-10-19"
}
```

The owner chooses which articles to register. `reviewDue` defaults to one year after the grant. Review the
permission again by that date, or sooner if Autism Speaks changes its terms.

## Follow-ups
| Id | Item | Owner |
|---|---|---|
| F-1 | Show the publisher on the evidence card (`sourcePublisher` on the evidence record; an HTTP contract change) | Engineering |
| F-2 | Choose the first Autism Speaks articles and add a source file for each | Owner |
| F-3 | Before the commercial version launches, check that the permission still stands and that no fee applies | Owner |

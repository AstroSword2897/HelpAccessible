# VERIFY-7: service proxies never relay an upstream body as HTML

_Tier A (security: content served on AuXel's origin). Branch `fix/verify-7-proxy-text-plain` from
`origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 1, item 5. Severity Low (see §1)._

## 1. Problem (code reading, 2026-10-10; red tests in §5)

The two same-origin service proxies relay whatever body the upstream service returns:

- `/api/aac/*` (`server/routes/registerAacProxyRoutes.ts`) to aac-service;
- `/api/skill-assessment*`, `/api/assessment/analyze` and `/api/assessment/item-bank`
  (`server/routes/registerAssessmentProxyRoutes.ts`) to assessment-service.

Both do `res.json(JSON.parse(text))`, and when the body isn't JSON, `res.send(text)`. Express sends
a string with **`Content-Type: text/html`** when no type is set. So an upstream error page, a
misrouted response, or a compromised or misconfigured upstream gets rendered as HTML on AuXel's
origin, with the caregiver's session cookies in scope.

**Why Low:**
- helmet sets `X-Content-Type-Options: nosniff` globally;
- in production its CSP (`script-src 'self' …`) blocks inline script;
- both upstreams are internal services behind a service token.

**Why fix it anyway:**
- there's no CSP in development;
- the relay shouldn't depend on CSP to stay safe;
- and the proxies' contract is JSON. Nothing legitimate needs HTML.

## 2. Intended behaviour

One helper, `relayUpstreamBody(res, status, text)` (`server/routes/relayUpstreamBody.ts`), used by
both proxies:
- **JSON body:** parsed and sent as `application/json` (unchanged).
- **Any other non-empty body:** sent as `text/plain; charset=utf-8`, byte for byte. It's never
  `text/html`, whatever the upstream's own `Content-Type` says.
- **Empty body:** status only (unchanged).
- The upstream status code is kept in every case (unchanged).

**Unchanged:**
- authentication, child authorization and child-mode pinning;
- the allowlist, the token, timeouts and the 502 "unreachable" path;
- metrics;
- the monolith-ingest step.

## 3. Governance

- `.claude/review-rules.md` security rules: no user- or service-controlled content is rendered as
  HTML on the app origin.
- No data, schema or API contract change: JSON responses are byte-identical; only the
  `Content-Type` of non-JSON bodies changes.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/routes/relayUpstreamBody.ts` (new) | The only place a proxied upstream body is written to the response; JSON or `text/plain`, never HTML |
| `server/routes/registerAacProxyRoutes.ts` | Uses the helper instead of its inline relay |
| `server/routes/registerAssessmentProxyRoutes.ts` | Uses the helper instead of its inline relay |

## 5. Tests (red before the fix)

- **Helper unit tests:** an HTML body goes out as `text/plain` with the body intact; JSON goes out
  as JSON; an empty body sends the status only.
- **Route tests:** an upstream answering `text/html` `<script>…</script>` reaches the browser as
  `text/plain` through `/api/aac/boards` and `/api/skill-assessment/latest`, with the upstream
  status kept.

**Mutations to check:**
- the helper's `text/plain` type removed;
- each proxy reverted to its inline `res.send(text)`.

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed.

**Red before the fix** (`server/routes/proxyHtmlRelay.test.ts`, upstream answering 502
`text/html` `<script>alert(document.cookie)</script>`):
- `/api/aac/boards` and `/api/skill-assessment` both returned `text/html; charset=utf-8`
  ("expected 'text/html; charset=utf-8' to be 'text/plain; charset=utf-8'");
- `relayUpstreamBody.test.ts` failed (no helper).

**Green after:** both routes return `text/plain; charset=utf-8` with the status (502) and the bytes
unchanged. JSON is still relayed as JSON. The helper's unit tests pass. The existing proxy tests
(`aacProxy.boundary`, `registerAssessmentProxyRoutes`, `.token`) are unchanged and pass: 24 tests
across 5 files.

**Mutation checks** (isolated worktree, clean tree before and after at `10f758c`; each file
restored with `git checkout --`). All killed:

| # | Mutation | Killed by |
|---|---|---|
| V1 | Helper sends with Express's default type (`res.send(text)`) | 3 tests |
| V2 | aac proxy back to its inline relay | aac route test |
| V3 | Assessment proxy back to its inline relay | assessment route test |

**Runs:**
- `tsc`: clean.
- Local CI mirror (`ci.yml`, 23 steps): 23/23 at `10f758c`, including the full unit suite with
  Postgres (327 files, 4534 tests).
- Extra jobs: 10/10, including gitleaks and Semgrep (78 rules on 6 changed files, 0 findings).

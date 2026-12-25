# NAV-1: put the ABC quick log in the dashboard sidebar (owner, 2026-12-24)

## What was wrong

A walkthrough on the isolated :3106 copy, as a new caregiver using the screens only, found no way to reach the ABC
quick log (`/dashboard/abc-log`) from a fresh account:

- the dashboard sidebar has no entry for it;
- Overview's "What to do next" says "Log a few moments (what happened before, what your child did, and what happened
  after), and suggestions will appear here", but doesn't say where;
- the only link is the "ABC quick log" button on Care guidance, and that button shows only after a skill assessment
  is saved (`client/src/pages/dashboard/Diagnose.tsx`).

ABC entries are what produce patterns and suggestions, so a new caregiver who hasn't done the assessment can't get
any suggestions.

The owner approved adding a sidebar link on 2026-12-24.

## Intended behaviour

| Where | Before | After |
|---|---|---|
| Dashboard sidebar (desktop and the phone menu) | no ABC entry | "ABC quick log", right after Overview, linking to `/dashboard/abc-log` |
| On `/dashboard/abc-log` | no sidebar item highlighted | "ABC quick log" is highlighted, like the other items |
| Care guidance | "ABC quick log" button after an assessment | unchanged |

The label is the page's own title, "ABC quick log", which Care guidance already uses.

## Governance

- Adds one navigation entry to an existing page; the owner approved it.
- No route, data, BLM, adaptive or walled-file change. The page and its access rules are unchanged.

## Responsibilities

| Unit | Change |
|---|---|
| `client/src/components/layout/DashboardLayout.tsx` | One more item in `navItems`; both the desktop sidebar and the phone menu render that list |

## Tests

`client/src/components/layout/DashboardLayout.nav.test.tsx`:
- the sidebar has an "ABC quick log" link to `/dashboard/abc-log`, placed right after Overview;
- on `/dashboard/abc-log` that link is the highlighted one.

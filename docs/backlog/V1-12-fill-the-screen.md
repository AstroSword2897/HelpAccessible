# V1-12: every screen fills the device's screen

## 1. Problem (measured 2026-12-22 on an isolated copy of the owner's local app)
- **Width.** Caregiver pages are boxed into a centre column, leaving the rest of a large screen empty:

  | Page | Content width at 1920×1080 | Cap |
  |---|---|---|
  | Dashboard, Configuration | 1248 px | `max-w-6xl` in `DashboardLayout` |
  | Home | 1024 px | `max-w-5xl` |
  | Sign in / sign up | 1152 px | `max-w-6xl` in `AuthShell` |
  | Welcome (setup) | 512 px | `max-w-lg` |

- **Height.** Full-screen surfaces use `h-screen` / `min-h-screen` / `100vh`: the child tablet, the Child Mode lock
  screen, the route guard's waiting screens, the assessment, Playtime and the welcome page.
  - On iPad and phone browsers, 100vh is the height **with the toolbars hidden**. While the address bar shows, the
    visible area is shorter, so the bottom of a full-height screen sits under the toolbar. For the tablet, that is
    the bottom row of Talk tiles.
- **Sideways scroll.** The child tablet uses `w-screen` (100vw). On a computer with a visible scrollbar, 100vw is
  wider than the page, so the tablet can scroll sideways.

## 2. What the owner asked (2026-12-22)
"Make sure the screen takes up whatever size on whatever device or screen it is; the entire screen should always take
the size of the screen."

## 3. Intended behaviour
1. **Height = the visible screen.**
   - Every full-screen surface uses the *dynamic* viewport height (`100dvh`): the area actually visible right now. It
     follows toolbars showing or hiding and the device turning.
   - Tailwind `h-dvh` / `min-h-dvh` / `max-h-dvh` replace `h-screen` / `min-h-screen` / `max-h-screen`.
   - In plain CSS, `100vh` stays as a fallback line before `100dvh`, for browsers without `dvh` (Safari before 15.4).
2. **Width = the page, never wider.** `w-screen` becomes `w-full`, so the scrollbar can't push the tablet sideways.
   `html`, `body` and `#root` take the full width and at least the full visible height.
3. **Page shells fill the width.**
   - The dashboard (every caregiver page inside it), home, sign-in / sign-up and the welcome page drop their
     page-width caps. They keep their side padding, so nothing touches the screen edge.
   - Inside a page, **paragraphs of text** keep a readable line length (their own `max-w-xl` / `2xl`). Dialogs (the PIN
     prompt) stay dialog-sized. Those aren't the page.
4. **Unchanged:** the child tablet's layout, tiles and the V1-10 tile sizing. They already size from the space they're
   given, so they now get the true visible space.

## 4. Rules this keeps
- No change to what any page shows or does: layout only.
- No new dependency. `dvh` is standard CSS, and Tailwind 3.4 has the utilities.
- The owner's local copy also has a UI-refresh home page (`HomeRefresh.tsx`) that isn't on main. When this goes onto
  that copy, the same rule is applied to that file too, and the PR says so.

## 5. Responsibilities
- `client/src/index.css`: `html` / `body` / `#root` fill; the two `100vh` rules gain a `100dvh` line.
- Page shells: `DashboardLayout.tsx`, `Home.tsx`, `AuthShell.tsx`, `Onboarding.tsx`. Their width caps are removed.
- Full-height surfaces: `ChildTablet.tsx`, `ChildModeLockedScreen.tsx`, `ProtectedRoute.tsx`, `PlayLayout.tsx`,
  `SkillAssessment.tsx`, `not-found.tsx`, `toast.tsx`. They move to the `dvh` classes.

## 6. Tests (written first)
`client/src/layout.fillTheScreen.test.ts` reads the client source:
- No `h-screen`, `min-h-screen`, `max-h-screen` or `w-screen` class anywhere in `client/src` (tests excluded).
- Every `100vh` in CSS is followed, in the same rule, by a `100dvh` line.
- `html`, `body` and `#root` are given full width and `100dvh` minimum height.
- The four page shells no longer carry their page-width caps (`max-w-6xl`, `max-w-5xl`, `max-w-lg` on the outer
  container), and `DashboardLayout`'s content and footer are full width.

Then measured in a running isolated copy at 390×844, 820×1180, 1180×820 and 1920×1080:
- no sideways scroll;
- the page content width equals the screen width minus padding;
- the tablet's height equals the visible height.

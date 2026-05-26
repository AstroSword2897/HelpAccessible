# Visual QA checklist (AuXel)

Use this after UI or branding changes. **Route** = path; **Verify** = what you should see without console errors.

| # | Route | Verify |
|---|-------|--------|
| 1 | `/` | AuXel title, **AppLogo** mark (blue tile + A), three feature cards, Sign in / Sign up when logged out |
| 2 | `/login` | Email/password, **Forgot password?**, reCAPTCHA widget if keys set, **← Home** |
| 3 | `/signup` | Name/email/password fields, **← Home** |
| 4 | `/forgot-password` | Email → OTP entry → new password steps; toasts on send/verify/success |
| 5 | `/reset-password?token=bad` | Invalid link message |
| 6 | `/dashboard` | Sidebar **AppLogo wordmark**, Overview content (charts or empty state) |
| 7 | `/dashboard/config` | Configuration form, spectrum section |
| 8 | `/dashboard/analytics` | Activity logs table |
| 9 | `/dashboard/diagnose` | Diagnose hub: disclaimer, checklist, external links |
| 10 | `/dashboard/account` | Profile / children / password |
| 11 | `/child` | Tablet UI (requires auth): modes Talk / Learn / Play |
| 12 | `/assessment` | Header wordmark, assessment steps |
| 13 | Polka background | Visible dots, slow drift (all authenticated + home) |

**Mobile:** collapse sidebar; header shows wordmark + menu.

**Themes:** Toggle child theme playful/calm in Configuration — root `theme-calm` / `theme-playful` and polka colors should shift.

---

## Automated browser pass (Cursor IDE browser)

When a dev server is available on **`http://127.0.0.1:3000`**, these routes were snapshot-checked:

| Route | Result |
| ----- | ------ |
| `/` | AuXel heading, Sign in / Sign up, feature links present |
| `/login` | Email, password, Forgot password?, Sign up |
| `/forgot-password` | Email, 6-digit code, new password, Back to sign in |
| `/dashboard/diagnose` (unauthenticated) | Redirects to `/login` (ProtectedRoute) |

*Authenticated surfaces (tablet, full dashboard, new Diagnose content) require signing in; re-run after login on a fresh dev server with latest build.*

---

*Automated tests do not replace this pass; they catch logic, not layout regressions.*

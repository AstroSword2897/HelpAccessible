# ADR 013: Native iOS delivery: Capacitor with bundled assets, token sessions, and an offline Talk

**Status:** Proposed. Draft for the plan's Step 4 decision gate; the spike evidence in §6 is partly
blocked (see §6).
**Date:** 2026-10-10
**Deciders:** Product owner, engineering (pending human acceptance)
**Plan:** ACTIVE PLAN Step 4; decision "iOS: the architecture ADR evaluates a Capacitor wrapper
first"; decision "Offline: Talk works offline in V1, including cold start".

## Context (verified in code, 2026-10-10)

- **There is no native project.** No `ios/` directory, no Capacitor, React Native or Xcode project
  (Phase 0 E, re-checked).
- **The client is a Vite single-page app** built to `dist/public` and served by Express from the
  same origin as the API (`vite.config.ts` `outDir`, `server/static.ts`).
- **API calls use relative paths:** `apiFetch` plus 26 direct `fetch("/api…")` calls in
  `client/src`. Nothing reads an API base URL.
- **Session:** an httpOnly cookie set by `server/routes/httpContext.ts` (`sameSite: "lax"`,
  `secure` in production), stored server-side (Postgres or Redis, `server/sessionStore.ts`). There
  is no bearer-token path.
- **Speech:** the Web Speech API (`speechSynthesis`, `client/src/lib/voiceTts.ts`,
  `hooks/use-tts.ts`), plus optional server voice. Speech failure must never block communication
  (V1-3 and VERIFY-6 keep taps and logs independent of speech).
- **Device storage:** localStorage for the tablet event queue, active child, boards and Learn & Play
  state; IndexedDB for the voice telemetry queue, the trial outbox and play-comm drafts.
- **No service worker and no offline shell:** cold start needs the network today.

## Options

| | A. Capacitor, bundled web assets | B. Capacitor, remote URL (`server.url`) | C. React Native / Swift rewrite |
|---|---|---|---|
| Offline cold start (decided requirement) | **Yes**: assets ship in the binary | **No**, unless a service worker works in WKWebView (needs App-Bound Domains; unproven) | Yes |
| Session auth | Origin is `capacitor://localhost`, so the `Lax` cookie isn't sent to the API → **needs token sessions** | Same-origin: cookie works | Token |
| API base | **Needs** a configurable base for the 26 + `apiFetch` calls | Unchanged | New client |
| App Store risk (Guideline 4.2, "repackaged website") | Lower: bundled, offline-capable app | **Higher**: a wrapped website with no offline value | Lowest |
| Code reuse | Full UI reuse | Full | Little |
| Cost | Medium (auth, API base, offline layer) | Low | Very high |

## Decision (proposed)

**A. Capacitor with bundled web assets**, because it's the only reuse-preserving option that meets
the offline cold-start requirement.

1. **API base.** One module resolves the API origin: same-origin on the web, a build-time
   `VITE_API_BASE` in the native build. Every relative `/api` call goes through it. A guard script
   fails CI on a new raw `fetch("/api`.
2. **Token sessions for native clients.** Login can return an opaque session token (same
   server-side session record and lifetime, hashed at rest like today). The native client stores it
   in the iOS Keychain (Capacitor secure-storage plugin) and sends `Authorization: Bearer`. Web
   keeps cookies. **Tier A:** its own ticket with an auth threat model (token theft, logout,
   deletion revoking it, rate limits), and CORS limited to the app's `capacitor://` origin.
3. **Offline Talk.**
   - The board catalog and the child's last profile are cached on the device, so Talk opens with
     no network.
   - Speech uses `speechSynthesis` in WKWebView if the spike shows it works offline, and a native TTS
     plugin otherwise. Either way a tap is shown and logged whether or not speech plays.
   - Taps go to the existing tablet event queue, which already acknowledges only 2xx (Step 5 adds the
     durable acknowledgement rules).
4. **Child mode and locks** are server-enforced, so they're unchanged. A tablet offline in child mode
   stays on Talk only.

## Consequences

- **New work (Steps 4–5):** the API-base module and guard; token sessions; the offline cache and
  queue rules; Capacitor project setup (bundle id, signing, icons); device QA (Step 10).
- **Kept:** the web app is unchanged for caregivers on browsers. No rewrite.
- **Risks:**
  - WKWebView speech voices and offline speech must be proven on devices (Step 10).
  - Background suspension may delay queued sync. That's acceptable: sync on resume.
  - The App Store privacy labels must cover the Keychain token and device storage (F0.4).

## Offline acceptance criteria (each needs its own test, Step 5)

1. **Cold start with no network:** the app opens to Talk.
2. **Talk is usable offline:** tiles, the message bar, and the six support words.
3. **Speech plays offline** (device-verified), or the tile still gives visible feedback.
4. **Taps made offline are queued** and synced after reconnect, with no duplicates (durable
   `client_event_id`).

## 6. Spike: evidence to collect before acceptance

| Check | How | Status (2026-10-10) |
|---|---|---|
| Capacitor iOS project builds and launches in the simulator | `npx cap add ios`, `xcodebuild` for a simulator, `simctl install/launch`, screenshot | **Blocked:** Xcode's first-launch components aren't installed (`xcodebuild -checkFirstLaunchStatus` exits 69), and installing them needs an administrator: `sudo xcodebuild -runFirstLaunch` |
| `speechSynthesis` exists and speaks in WebKit on iOS | A diagnostic page in the iOS simulator | Not run yet (see the Step 4 status note) |
| The `Lax` cookie is not sent from a `capacitor://` origin | Diagnostic page fetches the API with credentials | Not run (needs the native build) |
| localStorage and IndexedDB persist across app restarts | Diagnostic page, relaunch | Not run |
| Sign-in, Talk and speech in the simulator build | Manual, with screenshots | Not run |

**Native-container suitability** (Plan Step 4) can't be judged until those rows are filled in. If
speech or storage fails in WKWebView, option A still holds with native plugins; if the native
build itself is unworkable, this ADR is reopened.

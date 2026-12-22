# ADR 013: How the child tablet is delivered on iOS, native shell or browser

**Status:** Proposed. **Not accepted.** The evidence is incomplete; see §6.3 and §9. **Owner, 2026-12-21:** App Store
delivery is required for V1, and Xcode will be installed on this machine. That settles the choice in favour of §3,
which is now pending only the §6.3 simulator and device checks.
**Date:** 2026-12-21 (SP-12a). This supersedes the 2026-10-10 draft on branch `docs/adr-013-native-ios-delivery`
(commit `f7bcc5ee`, never merged). Its code findings are re-checked below.
**Deciders:** the product owner. Engineering prepares the evidence.
**Governing text:** `docs/v1_intel` §4 and §11.5; §18 A-4 (Talk offline, including cold start) and A-5 (evaluate a
Capacitor wrapper first). Evidence ledger `V3.capacitor`; test gates `FUN-4` and `A11Y-2`; registry entry
`native-shell` (AVAS-1).

## 1. Problem statement

V1 must put Talk on a child's iPad. It must open and speak with no network, from a cold start (A-4). The release
process ends in App Store submission (§11, §11.5).

Today the client is a web app served from the same origin as the API. It has no service worker and no native
project, so it cannot cold-start offline in any delivery form. This ADR decides how the tablet app is delivered:
- **native:** a Capacitor shell around the existing web app;
- **browser:** the web app installed from Safari, with a service worker.

Either way, Talk must keep its guarantees, and security, accessibility and the release process must still hold.

## 2. Requirements and constraints

| # | Requirement | Source | Kind |
|---|---|---|---|
| R1 | Talk opens to a usable board with no network, from a cold start | A-4 | Must |
| R2 | A tap is shown and logged whether or not speech plays; speech never blocks a tap | A-4, §4, V1-3 | Must |
| R3 | Speech works offline, or the tile still gives visible feedback | A-4 | Must (speech offline: verify) |
| R4 | Taps made offline are queued durably and synced once, with no duplicates | A-4; `tablet_events_client_event_id_unique` | Must |
| R5 | The released artifact is submitted to the App Store | §11, §11.5; owner 2026-12-21 | Must (confirmed by the owner) |
| R6 | VoiceOver, Switch Control, large text and reduced motion work on Talk | §4, board D-15, D-26, gate `A11Y-2` | Must |
| R7 | Child data stays isolated by family; no child data goes to outside hosts | §14, gate `SEC-6` | Must |
| R8 | The caregiver web app keeps working in browsers, unchanged | §11.1 | Must |
| R9 | Reuse the existing React client; no rewrite | §11.1, cost | Strong preference |
| R10 | The choice can be tested in CI and on devices at the levels the ledger requires (L2, L3) | AVAS, ledger | Must |

Constraints found in code on `main` (2026-12-21):
- **Session:** an httpOnly cookie, `SameSite=Lax` (`server/routes/httpContext.ts:274-276`), with no CORS and no
  bearer-token path.
- **API base:** API paths are relative. There are 26 raw `fetch("/api…")` calls plus `client/src/lib/apiFetch.ts`,
  and nothing reads an API base URL.
- **Device storage:** localStorage is used in 13 files, including the Talk event queue
  (`client/src/hooks/use-tablet-events.ts`), and IndexedDB in 4.
- **Speech:** the Web Speech API (`speechSynthesis`, `client/src/lib/voiceTts.ts`), with an optional server voice
  that needs the network.
- **Board images** are bundled (`client/public/boards`). The child's profile and settings come from the API.
- **No service worker, no native project.** There is no `ios/` or `android/` directory and no Capacitor dependency.
- **This machine has no Xcode yet,** only the command-line tools, so no iOS build or simulator run was possible
  (§6.3). The owner will install it here (2026-12-21).

## 3. Native architecture: Capacitor, web assets bundled in the app

- **Shell:** Capacitor's iOS project hosts the built client (`dist/public`) in a WKWebView. The assets ship inside
  the app, so the code needed for R1 is on the device by construction.
- **Origin:** the app runs at `capacitor://localhost`, so the API is cross-origin. The `Lax` session cookie is not
  sent to it. Community reports show WKWebView's cookie and tracking rules breaking cookie sign-in in such apps
  (sources 3–5).
- **Needs:**
  - **an API base module:** every `/api` call goes through one resolver, the same origin on the web and a
    build-time base in the native build, with a guard against new raw calls;
  - **token sessions for the native client:** the same server-side session record and lifetime, an opaque token
    kept in the iOS Keychain, and `Authorization: Bearer` on requests. This is security work with its own threat
    model;
  - **CORS** allowed only for the app's origin.
- **Offline data:** cache the board catalog and the child's last profile and settings on the device; keep the
  existing event queue. On a native build these can move to native storage plugins if WKWebView storage proves
  unreliable.
- **Speech:** `speechSynthesis` in WKWebView if it works offline on the device. Otherwise a native text-to-speech
  plugin (AVSpeechSynthesizer) behind the same `speak()` call.
- **Release:** every client change ships as an App Store build. The API must keep supporting the app versions
  still installed.

## 4. Browser architecture: an installable web app with a service worker

- **Shell:** the same client, served from the production origin and added to the Home Screen from Safari. A
  service worker caches the app shell, the board assets and the last profile and settings, and serves them with no
  network.
- **Origin:** same as the API, so the existing cookie session, CSRF posture and relative API paths are unchanged.
- **Offline data:** the same cache-and-queue design as §3, in the browser's storage. WebKit may evict website
  storage. The 7-day cap on script-writable storage applies to Safari. WebKit has said Home Screen web apps keep
  their own days-of-use counter, though a later bug report conflicts with that (sources 1–2). Persistent storage
  is granted by WebKit heuristics such as Home Screen use (source 2).
- **Speech:** `speechSynthesis` only. There is no native fallback.
- **Release:** a deploy updates every device on its next service-worker update. That needs a versioned cache and
  an update flow, so a stale shell can't call a newer API wrongly.
- **Distribution:** not through the App Store, so it fails **R5**. Apple reviewers reject
  wrapped websites that add nothing over the browser, under Guideline 4.2 (source 6), so the browser build can't
  simply be wrapped for the store later.

## 5. Comparative evaluation

| Dimension | Native (Capacitor, bundled) | Browser (installable, service worker) | Evidence |
|---|---|---|---|
| **R1 offline cold start** | Code is on the device by construction; data needs the cache layer | Works once the service worker has cached the shell: measured in WebKit through a real outage (§6.1). Depends on the cache surviving eviction | §6.1; sources 1–2 |
| **R2/R4 tap and queue** | Same client code; queue unchanged | Same | Existing tests: `ChildTablet.talkNeverWaits`, `talkKeepsEveryWord` |
| **R3 speech offline** | `speechSynthesis`, plus a native TTS fallback if needed | `speechSynthesis` only | 68 voices in desktop WebKit (§6.1); **iOS device check open** |
| **R5 App Store** | Meets it, if review accepts a bundled, offline-capable app | **Fails** (App Store delivery confirmed required) | §11.5; owner 2026-12-21; source 6 |
| **R6 accessibility** | WebKit accessibility tree (VoiceOver, Switch Control) plus native APIs if needed | WebKit accessibility tree | Same engine for both; **device check open (`A11Y-2`)** |
| **R7 security** | New: token sessions, Keychain, CORS for one origin, plugin surface. Child data also in native storage | Unchanged cookie model. Child data in browser storage, which the user or WebKit can clear | §2 constraints; sources 3–5 |
| **Storage reliability** | WKWebView storage for an app; native storage available as a fallback | WebKit eviction rules for websites; Home Screen carve-out with conflicting reports | Sources 1–2; **device check open** |
| **Performance** | No network fetch for the shell | Shell from the service-worker cache: 32 ms for the stand-in in WebKit, 29 ms in Chromium | §6.1. Real-app cold start not measured |
| **Maintenance** | Capacitor and iOS SDK upgrades, signing certificates, provisioning, Apple Developer membership | Service-worker cache versioning | — |
| **Testing** | Needs macOS CI runners with Xcode and simulators for L2; devices for L3 | Playwright WebKit already runs in the repo's synthetics; devices for L3 | — |
| **Deployment** | An App Store build per client change; the API supports installed versions | Instant; service-worker update flow | — |
| **Extensibility** | Native plugins: TTS, storage, haptics, managed-device features | Web APIs only | — |
| **Cost** | Medium: API base, token sessions, offline layer, project setup, device QA | Lower: offline layer and service worker | — |

**Shared work.** Both options need the same offline data layer: cache the board, profile and settings, keep the
queue, and sync once. Whichever is chosen, that work isn't wasted.

## 6. Recommendation with supporting evidence

**Recommendation: native delivery with Capacitor and bundled assets (§3), gated on the device evidence in §6.3.**
The owner has confirmed R5, so the browser option (§4) can't meet V1. Build the shared offline data layer now. It is
needed either way.

Why:
1. **R5 decides it.** The owner confirmed on 2026-12-21 that V1 is delivered through the App Store, and the browser
   option can't meet that.
2. **R1 holds by construction:** the shell is inside the app, so a cold start never needs a cache to have
   survived.
3. **It keeps a native fallback** for the two biggest unknowns, offline speech and storage reliability, without a
   rewrite (R9).

What would change it:
- The owner confirmed App Store delivery (2026-12-21), so the browser option is out for V1. It stays recorded in
  case that changes: §6.1 shows its offline cold start works in WebKit.
- If device checks show WKWebView fails R3 or R6 and no plugin fixes it, the native-rewrite alternative (§7) is
  reopened.

### 6.1 Measured (L1, desktop WebKit 26.5 and Chromium, Playwright 1.62, 2026-12-21)

The harness is in `docs/adr/013-spike/`. Results:

| Measurement | WebKit | Chromium |
|---|---|---|
| No service worker: reload after going offline | Fails | Fails (`ERR_INTERNET_DISCONNECTED`) |
| Service worker: new browser process, same profile, **server stopped** | **Opens** in 32 ms, controlled by the service worker | **Opens** in 29 ms |
| Queued tap in localStorage after the restart | Kept | Kept |
| `navigator.storage.persist()` in a plain tab | `false` | `false` |
| Storage quota reported | ~20.6 GB | ~10.7 GB |
| `speechSynthesis` voices | 68 | 180 |

Notes:
- With Playwright's **emulated** offline mode, WebKit failed both loads ("internal error"), and Chromium served the
  service-worker load. With the server really stopped, both engines served it. So the WebKit failure is an artifact
  of the emulation; tests must use a real outage.
- Desktop WebKit shares the engine with iOS, but not iOS's storage-eviction, Home Screen or speech-voice behaviour.
  Those are device checks.

### 6.2 Confirmed in code

The session, API, storage and speech facts in §2.

### 6.3 Open evidence: required before this ADR can be accepted

| Check | Needs | Decides |
|---|---|---|
| A Capacitor iOS build launches in the simulator with bundled assets | **Xcode**: the owner will install it here (needs disk space and an administrator) | Native feasibility |
| `speechSynthesis` speaks offline in WKWebView on an iPad, or a native TTS plugin does | Device or simulator | R3 |
| localStorage and IndexedDB in WKWebView survive app restarts and a week of disuse | Device | Storage reliability |
| A cookie isn't sent from `capacitor://localhost`, and a bearer token is | Simulator build | Confirms the token-session need |
| VoiceOver and Switch Control on Talk in the native build | Device | R6, `A11Y-2` |
| The real app's offline cold-start time on an iPad | Device | Performance budget (SP-15) |
| Whether App Review accepts the bundled app | Submission (later) | R5 risk |

## 7. Rejected alternatives

| Alternative | Why it's rejected |
|---|---|
| **Capacitor loading the remote site (`server.url`)** | Offline cold start then depends on a service worker inside WKWebView, which isn't proven. It is also the "wrapped website" that Guideline 4.2 reviews reject |
| **React Native or Swift rewrite** | Fails R9: it discards the tested React client, its safety tests and the Talk isolation work, at a very high cost. Reconsidered only if WKWebView fails R3 or R6 with no plugin fix |
| **Safari tab only, not installed** | The 7-day cap on script-writable storage applies to Safari tabs (sources 1–2), which risks the offline queue and cache. It also fails R5 |

## 8. Migration implications

**Shared by both options; can start now:**
- **Offline data layer:** cache the board catalog, the child's profile and settings, with a stated freshness rule.
  The event queue is kept, with its acknowledgement rules.
- **An offline-cold-start test:** a synthetic journey through a real outage (§6.1 method), for the web build now.
- **AVAS registry:** `native-shell` stays `notBuiltReason` until a project exists. `talk` gains the offline tests.

**Native only, after acceptance:**
- **API base module** and a guard against raw `/api` calls (26 call sites today).
- **Token sessions** for the native client, with a threat model: theft, logout, account deletion revoking the
  token, rate limits. Keychain storage. CORS for the app's origin only. Web cookies unchanged.
- **Capacitor project:** bundle id, signing, icons, privacy labels for device storage and the Keychain token.
- **CI:** macOS runners with Xcode for a simulator build (L2); device QA (L3).
- **API compatibility:** installed app versions must keep working against a newer server, so the API needs a
  support window.

**Browser only, if R5 is ever amended** (not planned: the owner confirmed App Store delivery):
- **Service worker** with versioned caches and an update flow.
- **Persistent-storage request** after Home Screen install.
- **Eviction monitoring:** what the tablet does when its cache is gone.

## 9. Risks and unresolved questions

**Risks:**
- Offline speech in WKWebView isn't proven. Mitigation: a native TTS plugin, and R2 (visual feedback) whatever
  happens with speech.
- WKWebView storage eviction for apps isn't measured. Mitigation: native storage plugins for the queue and cache.
- Token sessions add an authentication path. Mitigation: their own threat model and tests before any native
  build ships.
- App Review may still reject the app under 4.2. Mitigation: the offline Talk and native speech are app-specific
  value; the appeal path exists.
- Background suspension delays sync. Accepted: sync on resume.

**Questions for the owner:**
1. ~~Is App Store delivery required for V1?~~ **Answered 2026-12-21: yes.** This decides §3.
2. ~~Install Xcode on this machine?~~ **Answered 2026-12-21: yes, the owner will install it.** The §6.3 simulator
   checks run once it is installed. Free disk space is a constraint here: Xcode plus an iOS simulator runtime needs well
   over 15 GB. 22 GiB was free on the morning of 2026-12-21 and 13 GiB that afternoon, so space must be freed before
   the install.
3. Apple Developer enrollment and test devices: which iPad models, and are they managed (MDM)?
4. Is Android in scope for V1? The spec names only the App Store.

## Sources

1. WebKit Bugzilla 237350, "Web App Added to Home Screen Cookies Deleted After 7 Days" (2022): https://bugs.webkit.org/show_bug.cgi?id=237350
2. WebKit, "Updates to Storage Policy": https://webkit.org/?p=14403; and WebKit Bugzilla 276998 (2024): https://bugs.webkit.org/show_bug.cgi?id=276998
3. Capacitor Cookies API: https://capacitorjs.com/docs/apis/cookies
4. Ionic Forum, "Server set cookies not working on Capacitor iOS": https://forum.ionicframework.com/t/server-set-cookies-not-working-on-capacitor-ios/224688
5. WebKit Bugzilla 213510 (ITP and cookie authentication in WKWebView apps): https://bugs.webkit.org/show_bug.cgi?id=213510
6. Apple Developer Forums, Guideline 4.2 rejections of web-wrapper apps: https://developer.apple.com/forums/thread/829592; App Review Guidelines: https://developer.apple.com/support/downloads/terms/app-review-guidelines/App-Review-Guidelines-English-UK.pdf

Sources 1, 2 and 4–6 are bug reports, forum threads and policy posts, not current Apple policy statements. The
device checks in §6.3 take precedence over them.

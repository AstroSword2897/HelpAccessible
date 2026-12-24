# ADR-013 spike harness (SP-12a)

Stand-in pages and scripts behind the measurements in `docs/adr/013-native-ios-delivery.md` §6. They test the
browser engines, not AuXel itself. Nothing here is shipped or imported by the app.

- `site-nosw/`: a page with no service worker.
- `site-sw/`: the same page with a cache-first service worker and a manifest. It stands in for a Talk shell
  that must open with no network.
- `outage.mjs prime|cold <webkit|chromium> <profile-dir> <base-url>`:
  - `prime`: loads the page with the server up and queues a tap in localStorage;
  - `cold`: starts a new browser process on the same profile and loads the page with the server stopped.
- `measure.mjs <base-url>`: the first pass. Playwright's emulated offline mode, storage persistence and quota, and
  the number of speech voices.

## Run (local only; never against a deployed environment)

```bash
cd docs/adr/013-spike
python3 -I -m http.server 3197 --bind 127.0.0.1 &        # serves this folder only
node outage.mjs prime webkit "$(mktemp -d)" http://127.0.0.1:3197   # note the profile dir
kill %1                                                   # stop the server: a real outage
node outage.mjs cold webkit <same profile dir> http://127.0.0.1:3197
```

`playwright` resolves from the repo's `node_modules`. Run with a normal environment: under `env -i`, WebKit didn't
start within 180 s.

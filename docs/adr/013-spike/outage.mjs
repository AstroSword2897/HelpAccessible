// SP-12a: real outage instead of emulated offline. prime: load with the server up (service worker installs, a tap is
// queued). cold: a new browser process on the same profile, server stopped, loads the page.
import { webkit, chromium } from "playwright";
const [mode, engineName, dir, base] = process.argv.slice(2);
const engine = engineName === "webkit" ? webkit : chromium;
const ctx = await engine.launchPersistentContext(dir, { headless: true });
const p = ctx.pages()[0] ?? (await ctx.newPage());
const r = { engine: engineName, mode };
if (mode === "prime") {
  await p.goto(`${base}/site-sw/index.html`);
  r.serviceWorkerReady = await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.evaluate(() => localStorage.setItem("queued-tap", JSON.stringify({ text: "I want water" })));
  await p.waitForTimeout(500);
} else {
  const t0 = Date.now();
  r.coldStart = await p.goto(`${base}/site-sw/index.html`).then(() => p.textContent("#s")).catch((e) => `failed: ${String(e.message).split("\n")[0].slice(0, 90)}`);
  r.coldStartMs = Date.now() - t0;
  r.localStorageAfterRestart = await p.evaluate(() => localStorage.getItem("queued-tap")).catch((e) => `unreadable: ${String(e.message).slice(0, 60)}`);
  r.controlledByServiceWorker = await p.evaluate(() => Boolean(navigator.serviceWorker?.controller)).catch(() => null);
}
console.log(JSON.stringify(r));
await ctx.close();

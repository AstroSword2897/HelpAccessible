// SP-12a spike: browser-path capabilities in WebKit (Safari's engine) and Chromium, measured on a stand-in page.
import { webkit, chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const BASE = process.argv[2];
const out = {};
for (const [name, engine] of [["webkit", webkit], ["chromium", chromium]]) {
  const r = (out[name] = {});
  // A. no service worker: cold start offline.
  {
    const ctx = await engine.launchPersistentContext(mkdtempSync(join(tmpdir(), "a-")), { headless: true });
    const p = ctx.pages()[0] ?? (await ctx.newPage());
    await p.goto(`${BASE}/site-nosw/index.html`);
    await ctx.setOffline(true);
    r.noServiceWorkerOfflineReload = await p.reload().then(() => p.textContent("#s")).catch((e) => `failed: ${String(e.message).split("\n")[0].slice(0, 80)}`);
    await ctx.close();
  }
  // B + C. service worker + localStorage, then a full restart (new browser process, same profile), offline.
  {
    const dir = mkdtempSync(join(tmpdir(), "b-"));
    let ctx = await engine.launchPersistentContext(dir, { headless: true });
    let p = ctx.pages()[0] ?? (await ctx.newPage());
    await p.goto(`${BASE}/site-sw/index.html`);
    r.serviceWorkerApi = await p.evaluate(() => "serviceWorker" in navigator);
    r.serviceWorkerReady = await p
      .evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((res) => setTimeout(() => res(false), 5000))]))
      .catch(() => false);
    await p.evaluate(() => localStorage.setItem("queued-tap", JSON.stringify({ text: "I want water" })));
    r.storagePersistGranted = await p.evaluate(() => navigator.storage?.persist?.() ?? "unsupported").catch((e) => `error ${e.message}`);
    r.storageQuotaMB = await p.evaluate(async () => Math.round(((await navigator.storage?.estimate?.())?.quota ?? 0) / 1e6)).catch(() => null);
    const voices = await p.evaluate(() => new Promise((res) => {
      if (!("speechSynthesis" in window)) return res("no speechSynthesis");
      const n = speechSynthesis.getVoices().length;
      if (n) return res(n);
      speechSynthesis.onvoiceschanged = () => res(speechSynthesis.getVoices().length);
      setTimeout(() => res(speechSynthesis.getVoices().length), 2000);
    }));
    r.speechSynthesisVoices = voices;
    await ctx.close();
    ctx = await engine.launchPersistentContext(dir, { headless: true, offline: true });
    p = ctx.pages()[0] ?? (await ctx.newPage());
    const t0 = Date.now();
    r.serviceWorkerOfflineColdStart = await p.goto(`${BASE}/site-sw/index.html`).then(() => p.textContent("#s")).catch((e) => `failed: ${String(e.message).split("\n")[0].slice(0, 80)}`);
    r.coldStartMs = Date.now() - t0;
    r.localStorageAfterRestart = await p.evaluate(() => localStorage.getItem("queued-tap")).catch(() => null);
    await ctx.close();
  }
}
console.log(JSON.stringify(out, null, 2));

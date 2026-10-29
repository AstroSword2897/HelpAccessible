const B = "http://localhost:5001"; let cookie = "";
const login = await fetch(B + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "su-002@synthetic.auxel.test", password: process.env.SYNTHETICS_PASSWORD }) });
cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const r = await fetch(B + "/api/voice/warmup", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: "{}" });
console.log("warmup:", r.status, (await r.text()).slice(0, 200));

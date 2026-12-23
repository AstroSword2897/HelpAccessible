/** @vitest-environment node */
// PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): "Forgot your PIN?" after three wrong tries emails a one-time
// code to the account address; the code sets a new PIN once. Each test names the check that refused.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import type { MemoryStorage } from "../storage/MemoryStorage";
import { withApp } from "./parentalControlsTestHarness";
import { hashPassword } from "../security/password";
import { resetOtpSendRateLimitForTests } from "../security/otpSendRateLimit";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { logger } from "../log";

const sent = vi.hoisted(() => ({
  calls: [] as Array<{ to: string; code: string }>,
  fail: false,
  configured: true,
}));

vi.mock("../parentalPinResetEmail", () => ({
  getParentalPinResetMailStatus: () =>
    sent.configured ? { configured: true, provider: "smtp" } : { configured: false, provider: "none" },
  sendParentalPinResetEmail: vi.fn(async (to: string, code: string) => {
    sent.calls.push({ to, code });
    return sent.fail
      ? {
          ok: false,
          provider: "smtp",
          failureReason: "send_failed",
          accepted: [],
          rejected: [to],
          providerMessageId: null,
          providerLastEvent: null,
          detail: "refused",
        }
      : {
          ok: true,
          provider: "smtp",
          accepted: [to],
          rejected: [],
          providerMessageId: "<m@test>",
          providerLastEvent: "accepted",
          detail: "250 OK",
        };
  }),
}));

const OLD_PIN = "2468";
const NEW_PIN = "135790";

async function makeCaregiver(opts: { withPin?: boolean; failures?: number } = {}) {
  const user = await storage.createUser({
    email: `pin1-${Date.now()}-${Math.random()}@example.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  if (opts.withPin !== false) await storage.setParentalPin(user.id, await hashPassword(OLD_PIN));
  for (let i = 0; i < (opts.failures ?? 0); i += 1) await storage.recordParentalPinFailure(user.id);
  return user;
}

function sessionFor(user: { id: number; email: string; name: string }) {
  return { id: user.id, email: user.email, name: user.name, role: "caregiver" as const };
}

const FORGOT = "/api/parental-controls/pin/forgot";
const RESET = "/api/parental-controls/pin/reset";
const VERIFY = "/api/parental-controls/pin/verify";

function lastCode(): string {
  const call = sent.calls.at(-1);
  if (!call) throw new Error("no code was emailed");
  return call.code;
}

function wrongCode(code: string): string {
  return code === "000000" ? "111111" : "000000";
}

describe("PIN-1 forgot PIN: request a code", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    resetStorageForTests();
    resetOtpSendRateLimitForTests();
    resetRateLimitStateForTests();
    sent.calls = [];
    sent.fail = false;
    sent.configured = true;
  });

  it("unauthenticated → 401, nothing sent", async () => {
    await withApp(null, async (request) => {
      expect((await request("POST", FORGOT)).status).toBe(401);
      expect((await request("POST", RESET, { code: "123456", pin: NEW_PIN })).status).toBe(401);
    });
    expect(sent.calls).toHaveLength(0);
  });

  it("no PIN set → 400, nothing sent", async () => {
    const user = await makeCaregiver({ withPin: false, failures: 0 });
    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", FORGOT);
      expect(res.status).toBe(400);
      expect(res.json.message).toBe("No PIN set.");
    });
    expect(sent.calls).toHaveLength(0);
  });

  it.each([0, 1, 2])("refused after only %i wrong tries (server checks the threshold)", async (failures) => {
    const user = await makeCaregiver({ failures });
    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", FORGOT);
      expect(res.status).toBe(403);
      expect(res.json.code).toBe("forgot_pin_not_available");
    });
    expect(sent.calls).toHaveLength(0);
  });

  it("after three wrong tries: emails a code to the account address; the response never carries the code", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", FORGOT);
      expect(res.status).toBe(200);
      expect(res.json.ok).toBe(true);
      expect(res.json.expiresInMinutes).toBe(2);
      expect(String(res.json.sentTo)).toMatch(/^pi…@example\.com$/);
      expect(JSON.stringify(res.json)).not.toContain(lastCode());
    });
    expect(sent.calls).toEqual([{ to: user.email, code: expect.stringMatching(/^\d{6}$/) }]);

    const row = await storage.getParentalControls(user.id);
    expect(row?.pinResetCodeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.pinResetCodeHash).not.toContain(lastCode());
    const ttl = (row?.pinResetExpiresAt?.getTime() ?? 0) - Date.now();
    expect(ttl).toBeGreaterThan(110_000);
    expect(ttl).toBeLessThanOrEqual(120_000);

    const deliveries = [...(storage as unknown as MemoryStorage).emailDeliveries.values()];
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({ userId: user.id, purpose: "parental_pin_reset", recipient: user.email });
    expect(JSON.stringify(deliveries[0])).not.toContain(lastCode());
  });

  it("available while locked out (five wrong tries)", async () => {
    const user = await makeCaregiver({ failures: 5 });
    expect((await storage.getParentalControls(user.id))?.lockedUntil).not.toBeNull();
    await withApp(sessionFor(user), async (request) => {
      expect((await request("POST", FORGOT)).status).toBe(200);
    });
    expect(sent.calls).toHaveLength(1);
  });

  it("sends are limited: the fourth request in ten minutes → 429", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      for (let i = 0; i < 3; i += 1) expect((await request("POST", FORGOT)).status).toBe(200);
      expect((await request("POST", FORGOT)).status).toBe(429);
    });
    expect(sent.calls).toHaveLength(3);
  });

  it("mail not configured → 503, no code stored", async () => {
    sent.configured = false;
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      expect((await request("POST", FORGOT)).status).toBe(503);
    });
    expect(sent.calls).toHaveLength(0);
    expect((await storage.getParentalControls(user.id))?.pinResetCodeHash).toBeNull();
  });

  it("mail fails → 502 and the code is cleared", async () => {
    sent.fail = true;
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      expect((await request("POST", FORGOT)).status).toBe(502);
    });
    expect(sent.calls).toHaveLength(1);
    const row = await storage.getParentalControls(user.id);
    expect(row?.pinResetCodeHash).toBeNull();
    expect(row?.pinResetExpiresAt).toBeNull();
  });

  it("mail fails → logged through the structured logger with its reason and no email address (F-5, CI-1)", async () => {
    sent.fail = true;
    const warn = vi.spyOn(logger, "warn");
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      expect((await request("POST", FORGOT)).status).toBe(502);
    });
    const logged = warn.mock.calls.filter(([o]) => (o as { event_type?: string }).event_type === "parental_pin_reset_mail_failed");
    warn.mockRestore();
    expect(logged).toHaveLength(1);
    expect(logged[0][0]).toMatchObject({ userId: user.id, failureReason: "send_failed" });
    expect(JSON.stringify(logged[0])).not.toContain("@");
  });
});

describe("PIN-1 forgot PIN: use the code", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    resetStorageForTests();
    resetOtpSendRateLimitForTests();
    resetRateLimitStateForTests();
    sent.calls = [];
    sent.fail = false;
    sent.configured = true;
  });

  it("the right code sets the new PIN, clears the lockout and the code; old PIN stops working", async () => {
    const user = await makeCaregiver({ failures: 5 });
    await withApp(sessionFor(user), async (request) => {
      expect((await request("POST", FORGOT)).status).toBe(200);
      const res = await request("POST", RESET, { code: lastCode(), pin: NEW_PIN });
      expect(res.status).toBe(200);
      expect(res.json).toEqual({ pinIsSet: true, pinLockEnabled: false });

      const row = await storage.getParentalControls(user.id);
      expect(row).toMatchObject({ failedAttempts: 0, lockedUntil: null, pinResetCodeHash: null, pinResetExpiresAt: null });

      expect((await request("POST", VERIFY, { pin: OLD_PIN })).status).toBe(401);
      expect((await request("POST", VERIFY, { pin: NEW_PIN })).status).toBe(200);
    });
  });

  it("a code works once", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      await request("POST", FORGOT);
      const code = lastCode();
      expect((await request("POST", RESET, { code, pin: NEW_PIN })).status).toBe(200);
      const again = await request("POST", RESET, { code, pin: "999999" });
      expect(again.status).toBe(400);
      expect(again.json.code).toBe("reset_code_expired");
      expect((await request("POST", VERIFY, { pin: NEW_PIN })).status).toBe(200);
    });
  });

  it("wrong code → 401 with remaining attempts; after five wrong codes even the right one is refused", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      await request("POST", FORGOT);
      const code = lastCode();
      for (let i = 1; i <= 5; i += 1) {
        const res = await request("POST", RESET, { code: wrongCode(code), pin: NEW_PIN });
        expect(res.status).toBe(401);
        expect(res.json.remainingAttempts).toBe(5 - i);
      }
      const res = await request("POST", RESET, { code, pin: NEW_PIN });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe("reset_code_attempts_exhausted");
      expect((await request("POST", VERIFY, { pin: NEW_PIN })).status).toBe(401);
    });
  });

  it("an expired code is refused and the PIN is unchanged", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      await request("POST", FORGOT);
      const row = (storage as unknown as MemoryStorage).parentalControls.find((r) => r.userId === user.id)!;
      row.pinResetExpiresAt = new Date(Date.now() - 1);
      const res = await request("POST", RESET, { code: lastCode(), pin: NEW_PIN });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe("reset_code_expired");
      expect((await request("POST", VERIFY, { pin: OLD_PIN })).status).toBe(200);
    });
  });

  it("no code requested → 400 reset_code_expired", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      const res = await request("POST", RESET, { code: "123456", pin: NEW_PIN });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe("reset_code_expired");
    });
  });

  it("setting a PIN the normal way invalidates an outstanding code", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      await request("POST", FORGOT);
      const code = lastCode();
      expect((await request("PUT", "/api/parental-controls/pin", { pin: "8642" })).status).toBe(200);
      const res = await request("POST", RESET, { code, pin: NEW_PIN });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe("reset_code_expired");
      expect((await request("POST", VERIFY, { pin: "8642" })).status).toBe(200);
    });
  });

  it("another caregiver can't use the code", async () => {
    const owner = await makeCaregiver({ failures: 3 });
    const other = await makeCaregiver({ failures: 3 });
    let code = "";
    await withApp(sessionFor(owner), async (request) => {
      await request("POST", FORGOT);
      code = lastCode();
    });
    await withApp(sessionFor(other), async (request) => {
      const res = await request("POST", RESET, { code, pin: NEW_PIN });
      expect(res.status).toBe(400);
      expect(res.json.code).toBe("reset_code_expired");
    });
    await withApp(sessionFor(owner), async (request) => {
      expect((await request("POST", VERIFY, { pin: OLD_PIN })).status).toBe(200);
    });
  });

  it("input is validated: the code is six digits and the PIN 4-6 digits", async () => {
    const user = await makeCaregiver({ failures: 3 });
    await withApp(sessionFor(user), async (request) => {
      await request("POST", FORGOT);
      expect((await request("POST", RESET, { code: "12345", pin: NEW_PIN })).status).toBe(400);
      expect((await request("POST", RESET, { code: lastCode(), pin: "12" })).status).toBe(400);
      expect((await request("POST", RESET, { code: lastCode(), pin: "12ab" })).status).toBe(400);
      // Validation failures don't burn the code.
      expect((await request("POST", RESET, { code: lastCode(), pin: NEW_PIN })).status).toBe(200);
    });
  });
});

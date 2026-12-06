import { describe, expect, it } from "vitest";
import { CHILD_CRISIS_COPY } from "@shared/crisis/childCrisisCopy";
import { CRISIS_COPY, crisisSignalDecision, CRISIS_SIGNAL_COOLDOWN_MS, handleCrisisPress } from "./crisisSignalGuard";

// SAF-02: the tablet may say "already alerted" only after the server confirmed an alert.
describe("crisisSignalDecision", () => {
  const now = 1_000_000;

  it("sends when nothing is in flight and nothing was confirmed", () => {
    expect(crisisSignalDecision({ inFlight: false, lastConfirmedAtMs: null }, now)).toBe("send");
  });

  it("reports 'sending' (not 'already alerted') while a send is still in flight", () => {
    expect(crisisSignalDecision({ inFlight: true, lastConfirmedAtMs: null }, now)).toBe("sending");
  });

  it("reports 'already_alerted' only within the cooldown after a confirmed send", () => {
    const state = { inFlight: false, lastConfirmedAtMs: now - (CRISIS_SIGNAL_COOLDOWN_MS - 1) };
    expect(crisisSignalDecision(state, now)).toBe("already_alerted");
  });

  it("sends again once the cooldown after a confirmed send has passed", () => {
    const state = { inFlight: false, lastConfirmedAtMs: now - CRISIS_SIGNAL_COOLDOWN_MS };
    expect(crisisSignalDecision(state, now)).toBe("send");
  });

  it("sends again right after a failed send (a failure never records a confirmation)", () => {
    // After a failure the caller leaves lastConfirmedAtMs untouched (null here): the next press must send.
    expect(crisisSignalDecision({ inFlight: false, lastConfirmedAtMs: null }, now + 1)).toBe("send");
  });

  it("uses a 5 second cooldown", () => {
    expect(CRISIS_SIGNAL_COOLDOWN_MS).toBe(5000);
  });
});

describe("handleCrisisPress", () => {
  function harness(sendImpl: () => Promise<{ message?: string | null }>) {
    let t = 10_000;
    const notes: Array<[string, string]> = [];
    const sends: number[] = [];
    const deps = {
      state: { current: { inFlight: false, lastConfirmedAtMs: null } as { inFlight: boolean; lastConfirmedAtMs: number | null } },
      now: () => t,
      send: () => { sends.push(t); return sendImpl(); },
      notify: (title: string, description: string) => { notes.push([title, description]); },
    };
    return { deps, notes, sends, advance: (ms: number) => { t += ms; } };
  }

  it.each([new TypeError("Failed to fetch"), new Error("Child not found."), "string rejection"])(
    "a failed send always tells the child \"Please try again.\" and reports the technical reason elsewhere (%s)",
    async (failure) => {
      const reported: unknown[] = [];
      const h = harness(async () => { throw failure; });
      await handleCrisisPress({ ...h.deps, onError: (err: unknown) => reported.push(err) });
      expect(h.notes).toEqual([["Could not send message", "Please try again."]]);
      expect(reported).toEqual([failure]);
    },
  );

  it("the tablet copy is the shared copy the server routes use", () => {
    expect(CRISIS_COPY).toBe(CHILD_CRISIS_COPY);
  });

  it("after a failed send, a second press within 5 s sends again and never says a grown-up was notified", async () => {
    let fail = true;
    const h = harness(async () => { if (fail) throw new Error("network down"); return { message: null }; });

    await handleCrisisPress(h.deps);
    expect(h.notes[0][0]).toBe("Could not send message");

    h.advance(1000);
    fail = false;
    const second = await handleCrisisPress(h.deps);

    expect(second).toBe("send");
    expect(h.sends).toHaveLength(2);
    expect(h.notes[1]).toEqual(["Message sent", "Your message was recorded for your grown-up."]);
    expect(h.notes.some(([, text]) => /already recorded/.test(text))).toBe(false);
  });

  it("a press while the first send is still in flight says 'Still sending' and does not send twice", async () => {
    let resolveSend: (v: { message?: string | null }) => void = () => {};
    const h = harness(() => new Promise((r) => { resolveSend = r; }));

    const first = handleCrisisPress(h.deps);
    const second = await handleCrisisPress(h.deps);
    expect(second).toBe("sending");
    expect(h.notes[0][0]).toBe("Still sending");
    expect(h.sends).toHaveLength(1);

    resolveSend({ message: null });
    await first;
  });

  it("says the message is already recorded only after a confirmed send, within the cooldown", async () => {
    const h = harness(async () => ({ message: "Your message was recorded for your grown-up." }));
    await handleCrisisPress(h.deps);
    h.advance(CRISIS_SIGNAL_COOLDOWN_MS - 1);
    expect(await handleCrisisPress(h.deps)).toBe("already_alerted");
    expect(h.sends).toHaveLength(1);
    expect(h.notes[1]).toEqual(["Message sent", "Your message is already recorded for your grown-up."]);
  });

  it("never tells the child that a grown-up was notified or that help is on the way (P0-4)", async () => {
    let fail = true;
    const h = harness(async () => { if (fail) throw new Error("network down"); return { message: null }; });
    await handleCrisisPress(h.deps);
    fail = false;
    h.advance(1000);
    await handleCrisisPress(h.deps);
    await handleCrisisPress(h.deps);
    const said = h.notes.map(([title, text]) => `${title} ${text}`).join(" | ");
    expect(said).not.toMatch(/on the way|notified|already knows|help is coming/i);
  });
});

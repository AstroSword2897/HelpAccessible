import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";

describe("memory lapThemePreference", () => {
  it("inserts from missing, no-ops same override, conflicts on version, audits only on change", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({
      email: `theme-pref-${Date.now()}@example.com`,
      passwordHash: "hash",
      name: "Theme Pref",
      role: "caregiver",
    });
    const child = await store.createChildProfile({
      userId: user.id,
      name: "child",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });

    expect(await store.getLapThemePreference(child.id)).toBeNull();

    const first = await store.putLapThemePreference({
      childId: child.id,
      override: "dino_dig",
      expectedVersion: 0,
      actorUserId: user.id,
      actorRole: "caregiver",
    });
    expect(first).toEqual({ ok: true, version: 1, changed: true });
    expect(await store.countLapThemePrefAudit(child.id)).toBe(1);

    const noop = await store.putLapThemePreference({
      childId: child.id,
      override: "dino_dig",
      expectedVersion: 1,
      actorUserId: user.id,
      actorRole: "caregiver",
    });
    expect(noop).toEqual({ ok: true, version: 1, changed: false });
    expect(await store.countLapThemePrefAudit(child.id)).toBe(1);

    const conflict = await store.putLapThemePreference({
      childId: child.id,
      override: "train_station",
      expectedVersion: 0,
      actorUserId: user.id,
      actorRole: "caregiver",
    });
    expect(conflict).toEqual({ ok: false, error: "version_conflict", version: 1 });

    const changed = await store.putLapThemePreference({
      childId: child.id,
      override: "auto",
      expectedVersion: 1,
      actorUserId: user.id,
      actorRole: "caregiver",
    });
    expect(changed).toEqual({ ok: true, version: 2, changed: true });
    expect(await store.countLapThemePrefAudit(child.id)).toBe(2);
    expect(await store.getLapThemePreference(child.id)).toEqual({
      override: "auto",
      version: 2,
    });
  });
});

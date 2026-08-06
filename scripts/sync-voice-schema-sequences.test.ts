import { describe, expect, it, vi } from "vitest";
import { syncVoiceSchemaSequences } from "./sync-voice-schema-sequences";

function fakeClient(maxIdByTable: Record<string, number | null>) {
  return {
    query: vi.fn(async (sql: string, params: [string, string]) => {
      const [table] = params;
      const maxId = maxIdByTable[table] ?? null;
      return { rows: [{ setval: maxId ?? 1 }] };
    }),
  };
}

describe("syncVoiceSchemaSequences", () => {
  it("syncs every known shadow table sequence to its current max id", async () => {
    const client = fakeClient({
      "voice.pronunciation_overrides": 35,
      "voice.voice_usage_events": 6,
      "voice.voice_system_events": 10,
    });

    const results = await syncVoiceSchemaSequences(client as never);

    expect(results).toEqual([
      { table: "voice.pronunciation_overrides", syncedTo: 35 },
      { table: "voice.voice_usage_events", syncedTo: 6 },
      { table: "voice.voice_system_events", syncedTo: 10 },
    ]);
    expect(client.query).toHaveBeenCalledTimes(3);
  });

  it("falls back to 1 for an empty table", async () => {
    const client = fakeClient({ "voice.pronunciation_overrides": null });
    const [result] = await syncVoiceSchemaSequences(client as never);
    expect(result).toEqual({ table: "voice.pronunciation_overrides", syncedTo: 1 });
  });
});

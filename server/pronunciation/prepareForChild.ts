import {
  mergeOverrideMaps,
  prepareSpeakableTextAsync,
  type PrepareSpeakableResult,
} from "@shared/pronunciation/prepareSpeakableText";
import { g2pWord } from "./g2p";
import { listPronunciationOverrides } from "./store";

export async function prepareSpeakableForChild(
  text: string,
  childId?: number | null,
): Promise<PrepareSpeakableResult & { overrideCount: number }> {
  const rows = await listPronunciationOverrides(childId ?? null);
  const global = rows.filter((r) => r.childId == null);
  const child = childId != null ? rows.filter((r) => r.childId === childId) : [];
  const overrides = mergeOverrideMaps(global, child);

  const result = await prepareSpeakableTextAsync(text, {
    overrides,
    g2p: g2pWord,
  });

  return { ...result, overrideCount: Object.keys(overrides).length };
}

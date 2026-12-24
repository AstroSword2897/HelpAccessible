/**
 * Layered speakable-text prep for TTS.
 * 1) Normalizer  2) Exception overrides  3) Acronyms  4) G2P review flag (never spoken, V1-7) / passthrough
 * Display text is unchanged — only the spoken string is prepared.
 */
import type { PronunciationOverride } from "./types";

const KNOWN_ACRONYMS = new Set([
  "ICU",
  "ER",
  "ED",
  "CPR",
  "AED",
  "IV",
  "AAC",
  "ASL",
  "ADHD",
  "PTSD",
  "MRI",
  "CT",
  "EEG",
  "EKG",
  "ECG",
  "OT",
  "PT",
  "SLP",
  "NPO",
  "PRN",
  "BP",
  "HR",
  "O2",
]);

export type PrepareSpeakableOptions = {
  /** term(lower) → spoken form; child overrides win over global */
  overrides?: Record<string, string>;
  /** Optional G2P: return spoken respelling or null to skip */
  g2p?: (word: string) => string | null | Promise<string | null>;
};

export type PrepareSpeakableResult = {
  speakable: string;
  /** Tokens that used G2P (candidates for caregiver review) */
  g2pTokens: string[];
  /** Tokens with no override and no G2P hit (left as-is) */
  passthroughTokens: string[];
};

function sayAcronym(token: string): string {
  return token.split("").join(" ");
}

function overridesFromRows(rows: PronunciationOverride[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const row of rows) {
    map[row.term.trim().toLowerCase()] = row.spoken.trim();
  }
  return map;
}

export function mergeOverrideMaps(
  globalRows: PronunciationOverride[],
  childRows: PronunciationOverride[],
): Record<string, string> {
  return {
    ...overridesFromRows(globalRows),
    ...overridesFromRows(childRows),
  };
}

async function sayToken(
  raw: string,
  overrides: Record<string, string>,
  g2p: PrepareSpeakableOptions["g2p"],
  g2pTokens: string[],
  passthroughTokens: string[],
): Promise<string> {
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const leading = raw.match(/^\W*/)?.[0] ?? "";
  const trailing = raw.match(/\W*$/)?.[0] ?? "";
  const core = trimmed.replace(/^\W+|\W+$/g, "");
  if (!core) return raw;

  const lower = core.toLowerCase();
  if (overrides[lower]) {
    return `${leading}${overrides[lower]}${trailing}`;
  }

  if (/^[A-Z]{2,6}$/.test(core) || KNOWN_ACRONYMS.has(core.toUpperCase())) {
    return `${leading}${sayAcronym(core.toUpperCase())}${trailing}`;
  }

  // V1-7: g2p only flags a word for caregiver review. Its respelling is never spoken, because the voices
  // read rewritten text literally ("anxious" became "an ksi us"). Only saved fixes change the spoken word.
  if (g2p && shouldTryG2p(lower)) {
    const spoken = await g2p(lower);
    if (spoken && spoken.toLowerCase() !== lower) {
      g2pTokens.push(lower);
      return raw;
    }
  }

  passthroughTokens.push(lower);
  return raw;
}

/** Skip G2P for short everyday words — TTS usually handles them. */
export function shouldTryG2p(word: string): boolean {
  if (word.length < 7) return false;
  if (/^\d+$/.test(word)) return false;
  return true;
}

/**
 * Prepare text for TTS using layered pronunciation.
 */
export async function prepareSpeakableTextAsync(
  text: string,
  options: PrepareSpeakableOptions = {},
): Promise<PrepareSpeakableResult> {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return { speakable: "", g2pTokens: [], passthroughTokens: [] };
  }

  const overrides = options.overrides ?? {};
  const g2pTokens: string[] = [];
  const passthroughTokens: string[] = [];
  const parts = cleaned.split(/(\s+)/);
  const out: string[] = [];

  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      out.push(part);
      continue;
    }
    out.push(await sayToken(part, overrides, options.g2p, g2pTokens, passthroughTokens));
  }

  const speakable = out
    .join("")
    .replace(/([.!?])\s+/g, "$1 … ")
    .replace(/,\s+/g, ", ");

  return { speakable, g2pTokens, passthroughTokens };
}

/** Sync helper when no async G2P is needed (tests / offline thin client). */
export function prepareSpeakableText(
  text: string,
  overrides: Record<string, string> = {},
): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  const spoken = cleaned
    .split(/(\s+)/)
    .map((part) => {
      if (/^\s+$/.test(part)) return part;
      const leading = part.match(/^\W*/)?.[0] ?? "";
      const trailing = part.match(/\W*$/)?.[0] ?? "";
      const core = part.trim().replace(/^\W+|\W+$/g, "");
      if (!core) return part;
      const lower = core.toLowerCase();
      if (overrides[lower]) return `${leading}${overrides[lower]}${trailing}`;
      if (/^[A-Z]{2,6}$/.test(core) || KNOWN_ACRONYMS.has(core.toUpperCase())) {
        return `${leading}${sayAcronym(core.toUpperCase())}${trailing}`;
      }
      return part;
    })
    .join("");

  return spoken.replace(/([.!?])\s+/g, "$1 … ").replace(/,\s+/g, ", ");
}

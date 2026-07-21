/**
 * Lightweight English grapheme→spoken fallback when no exception exists.
 * Prefer caregiver/seed overrides; this only runs for longer uncommon tokens.
 * Optional: espeak-ng IPA when installed on the host.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Common English orthography → speakable chunks (not a full linguistic G2P). */
const RULES: Array<[RegExp, string]> = [
  [/tion\b/gi, " shun"],
  [/sion\b/gi, " zhun"],
  [/cious\b/gi, " shus"],
  [/tious\b/gi, " shus"],
  [/phile\b/gi, " file"],
  [/ph/gi, " f"],
  [/ugh\b/gi, ""],
  [/que\b/gi, " k"],
  [/gue\b/gi, " g"],
  [/kn/gi, " n"],
  [/wr/gi, " r"],
  [/cial\b/gi, " shul"],
  [/ture\b/gi, " cher"],
  [/ous\b/gi, " us"],
  [/ive\b/gi, " iv"],
  [/ize\b/gi, " ize"],
  [/ise\b/gi, " ize"],
  [/aea/gi, " ee uh"],
  [/oe/gi, " ee"],
  [/ae/gi, " ee"],
  [/ch\b/gi, " k"],
  [/x/gi, " ks"],
];

function heuristicRespell(word: string): string {
  let w = word.toLowerCase();
  for (const [re, rep] of RULES) {
    w = w.replace(re, rep);
  }
  // Insert soft spaces between consonant clusters for TTS pacing
  w = w
    .replace(/([aeiouy])([^aeiouy\s]{2,})/gi, (_, v, c) => `${v} ${c}`)
    .replace(/\s+/g, " ")
    .trim();
  return w || word;
}

async function espeakIpa(word: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      "espeak-ng",
      ["-v", "en-us", "-q", "--ipa", word],
      { timeout: 1500, maxBuffer: 16_384 },
    );
    const ipa = stdout.trim().replace(/\s+/g, "");
    if (!ipa) return null;
    // XTTS reads Latin better than raw IPA — convert lightly
    return ipaToRoughSpeakable(ipa);
  } catch {
    return null;
  }
}

/** Rough IPA → Latin speakable (lossy; exceptions should override). */
function ipaToRoughSpeakable(ipa: string): string {
  return ipa
    .replace(/[\/\[\]]/g, "")
    .replace(/ˈ|ˌ|ː|\./g, " ")
    .replace(/θ/g, "th")
    .replace(/ð/g, "dh")
    .replace(/ʃ/g, "sh")
    .replace(/ʒ/g, "zh")
    .replace(/ŋ/g, "ng")
    .replace(/ʧ|tʃ/g, "ch")
    .replace(/ʤ|dʒ/g, "j")
    .replace(/æ/g, "a")
    .replace(/ɑ|ɒ/g, "ah")
    .replace(/ɔ/g, "aw")
    .replace(/ə|ɚ|ʌ/g, "uh")
    .replace(/ɛ/g, "eh")
    .replace(/ɪ/g, "ih")
    .replace(/i/g, "ee")
    .replace(/ʊ/g, "oo")
    .replace(/u/g, "oo")
    .replace(/eɪ/g, "ay")
    .replace(/aɪ/g, "eye")
    .replace(/ɔɪ/g, "oy")
    .replace(/oʊ|əʊ/g, "oh")
    .replace(/aʊ/g, "ow")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * G2P fallback for a single word. Returns null to leave the token unchanged.
 */
export async function g2pWord(word: string): Promise<string | null> {
  const w = word.trim().toLowerCase();
  if (w.length < 7) return null;

  const fromEspeak = await espeakIpa(w);
  if (fromEspeak && fromEspeak.length > 1) return fromEspeak;

  const rough = heuristicRespell(w);
  if (rough.replace(/\s/g, "") === w) return null;
  return rough;
}

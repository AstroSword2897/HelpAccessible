/**
 * Lightweight enrollment clip quality checks (browser-side).
 * Rejects near-silent / too-short takes before they enter the voice model.
 */

export type ClipQualityResult =
  | { ok: true; rms: number; durationSec: number }
  | { ok: false; reason: string; rms?: number; durationSec?: number };

const MIN_DURATION_SEC = 1.2;
const MIN_RMS = 0.012; // empirical floor for "audible speech" in [-1,1] PCM

export async function assessEnrollmentClip(blob: Blob): Promise<ClipQualityResult> {
  if (blob.size < 200) {
    return { ok: false, reason: "No audio captured. Hold Record while speaking." };
  }

  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const ab = await blob.arrayBuffer();
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(ab.slice(0));
    } finally {
      void ctx.close().catch(() => {});
    }

    const durationSec = decoded.duration;
    if (durationSec < MIN_DURATION_SEC) {
      return {
        ok: false,
        reason: "Recording too short — speak the full phrase (at least ~2 seconds).",
        durationSec,
      };
    }

    const channel = decoded.getChannelData(0);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < channel.length; i++) {
      const s = channel[i]!;
      sumSq += s * s;
      const a = Math.abs(s);
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sumSq / Math.max(channel.length, 1));

    if (rms < MIN_RMS || peak < 0.04) {
      return {
        ok: false,
        reason: "Too quiet — move closer to the mic and speak a bit louder.",
        rms,
        durationSec,
      };
    }

    return { ok: true, rms, durationSec };
  } catch {
    // If decode fails (rare codec), allow size-based acceptance so enrollment isn't blocked.
    if (blob.size < 2_000) {
      return { ok: false, reason: "Could not validate audio. Please re-record." };
    }
    return { ok: true, rms: 0, durationSec: 0 };
  }
}

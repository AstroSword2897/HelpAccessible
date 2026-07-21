const SILENCE_S = 0.4;
const SAMPLE_RATE = 22050;

function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  const str = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  str(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buf;
}

/** Decode any browser-recorded blob (webm/mp4/ogg) to mono 22.05 kHz WAV for the voice service. */
export async function blobToWav(blob: Blob, sampleRate = SAMPLE_RATE): Promise<Blob> {
  if (blob.type.includes("wav") || blob.type === "audio/wave") {
    return blob;
  }

  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * sampleRate));
    const offline = new OfflineAudioContext(1, frames, sampleRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return new Blob([encodeWav(rendered.getChannelData(0), sampleRate)], { type: "audio/wav" });
  } finally {
    void ctx.close().catch(() => {});
  }
}

export async function stitchAudioBlobs(blobs: Blob[]): Promise<Blob> {
  if (blobs.length === 0) throw new Error("No audio clips to stitch");

  const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const decoded = await Promise.all(
    blobs.map(async (b) => ctx.decodeAudioData(await b.arrayBuffer())),
  );

  const silenceFrames = Math.floor(SILENCE_S * SAMPLE_RATE);
  const totalFrames = decoded.reduce((n, b) => n + b.length + silenceFrames, silenceFrames);

  const out = new OfflineAudioContext(1, totalFrames, SAMPLE_RATE);
  let cursor = SILENCE_S;
  for (const buf of decoded) {
    const src = out.createBufferSource();
    src.buffer = buf;
    src.connect(out.destination);
    src.start(cursor);
    cursor += buf.duration + SILENCE_S;
  }

  const rendered = await out.startRendering();
  return new Blob([encodeWav(rendered.getChannelData(0), SAMPLE_RATE)], { type: "audio/wav" });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

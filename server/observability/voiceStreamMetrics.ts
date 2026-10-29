/**
 * VOICE-1 §5: how each proxied voice stream went. One bounded label, `outcome`; never text, audio, child or
 * enrollment ids. In Prometheus (collector namespace `auxel`): auxel_voice_stream_first_byte_milliseconds_*,
 * auxel_voice_stream_duration_milliseconds_*, auxel_voice_stream_bytes_*.
 */
import { metrics, type Histogram } from "@opentelemetry/api";

export type VoiceStreamOutcome = "completed" | "failed" | "client_closed";

let firstByte: Histogram | undefined;
let duration: Histogram | undefined;
let bytes: Histogram | undefined;

function ensure(): void {
  if (firstByte) return;
  const m = metrics.getMeter("auxel");
  firstByte = m.createHistogram("voice.stream.first_byte", {
    description: "Time from the proxied stream request to the voice service's headers",
    unit: "ms",
  });
  duration = m.createHistogram("voice.stream.duration", {
    description: "Time from the headers to the end of the proxied stream, however it ended",
    unit: "ms",
  });
  bytes = m.createHistogram("voice.stream.bytes", { description: "Audio bytes delivered by one proxied stream", unit: "By" });
}

export function recordVoiceStream(args: {
  outcome: VoiceStreamOutcome;
  firstByteMs: number;
  durationMs: number;
  bytes: number;
}): void {
  ensure();
  const attributes = { outcome: args.outcome };
  firstByte!.record(args.firstByteMs, attributes);
  duration!.record(args.durationMs, attributes);
  bytes!.record(args.bytes, attributes);
}

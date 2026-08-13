import { useState, useRef, useCallback, useEffect } from "react";
import { Mic, MicOff, RotateCcw, Play, CheckCircle2, ChevronRight, Loader2, Volume2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { blobToBase64, blobToWav } from "@/lib/audioStitch";
import { assessEnrollmentClip } from "@/lib/enrollmentClipQuality";
import { api } from "@shared/routes";
import type { VoiceTone } from "@shared/schema";

/**
 * Longer passages than a single short line — this recording doubles as training data for a
 * background voice fine-tune (see docs/VOICE.md), which needs at least ~120s of audio total.
 * ~12 passages of natural speech at a normal pace land comfortably above that floor.
 */
const PHRASES = [
  "The quick brown fox jumps over the lazy dog while the sun sets behind the hills. It was a calm and quiet evening in the countryside.",
  "Hello there, it's wonderful to hear your voice today. I hope you are having a good morning and that everything is going well for you.",
  "I would like some help please, could you come over here for a moment. There is something I want to show you and talk about.",
  "One, two, three, four, five, six, seven, eight, nine, ten. Counting slowly and clearly helps the voice model learn how numbers sound.",
  "The sun is bright and the sky is very blue today, with just a few clouds drifting slowly across the horizon in the distance.",
  "I feel happy when I hear a kind and friendly voice, especially after a long and busy day full of many small tasks.",
  "Good morning, good afternoon, and good evening to you, whenever you happen to be listening to this recording of my voice.",
  "Please and thank you are the kindest words to say, and they make every conversation feel warmer and more welcoming to everyone involved.",
  "Sometimes I like to take a walk outside and enjoy the fresh air, especially when the weather is calm and pleasant like this.",
  "Reading out loud for a little while helps capture how my voice naturally sounds when I am speaking normally and comfortably.",
  "Every person has a voice that sounds a little different, with its own rhythm, pitch, and way of saying things clearly.",
  "Thank you for listening all the way to the end of this recording, your patience really does help make this work better.",
] as const;

const MAX_RECORDING_MS = 20_000;
/** Coqui's fine-tuning trainer refuses to start below ~120s total; this is our comfortable margin. */
const FINETUNE_TARGET_SECONDS = 150;

/**
 * Prefer clean mono capture. Echo cancellation, noise suppression, and AGC are WebRTC
 * call-quality filters — they compress dynamics and strip the timbre/formant detail XTTS
 * needs for cloning, which is what makes enrollments come out sounding processed/robotic
 * rather than like the speaker. No audio plays back during recording, so AEC has nothing
 * to cancel here; disable all three for the rawest possible reference signal.
 */
const ENROLL_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: { ideal: 1 },
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

function createEnrollmentRecorder(stream: MediaStream): MediaRecorder {
  const mimeType = pickRecorderMimeType();
  try {
    if (mimeType) return new MediaRecorder(stream, { mimeType });
  } catch {
    /* fall through */
  }
  return new MediaRecorder(stream);
}

export type TonePreset = {
  id: VoiceTone;
  label: string;
  description: string;
  emoji: string;
};

export const TONE_PRESETS: TonePreset[] = [
  { id: "neutral", label: "Neutral", description: "Balanced, everyday speech", emoji: "💬" },
  { id: "calm", label: "Calm", description: "Slower, soothing delivery", emoji: "😌" },
  { id: "happy", label: "Happy", description: "Upbeat and warm", emoji: "😊" },
  { id: "serious", label: "Serious", description: "Clear, measured tone", emoji: "🎯" },
  { id: "excited", label: "Excited", description: "Energetic and lively", emoji: "🌟" },
  { id: "whisper", label: "Whisper", description: "Soft and gentle delivery", emoji: "🤫" },
  { id: "warm", label: "Warm", description: "Friendly and reassuring", emoji: "🤗" },
  { id: "playful", label: "Playful", description: "Light, fun-sounding speech", emoji: "🎈" },
];

type ClipState = { blob: Blob | null; url: string | null; done: boolean; durationSec: number };

type Props = {
  childId: number;
  caregiverConsentAt: string | undefined;
  currentEnrollmentClipCount?: number;
  currentEnrollmentId?: string | null;
  initialTone?: VoiceTone;
  onEnrolled: (
    enrollmentId: string,
    clipCount: number,
    defaultTone?: VoiceTone,
    finetuneJobId?: string | null,
  ) => void;
  onClose: (chosenTone: VoiceTone) => void;
};

export function VoiceEnrollmentWizard({
  childId,
  caregiverConsentAt,
  currentEnrollmentClipCount,
  currentEnrollmentId,
  initialTone = "neutral",
  onEnrolled,
  onClose,
}: Props) {
  const { toast } = useToast();
  const [step, setStep] = useState<"phrases" | "tone">("phrases");
  const [selectedTone, setSelectedTone] = useState<VoiceTone>(initialTone);
  const [clips, setClips] = useState<ClipState[]>(
    PHRASES.map(() => ({ blob: null, url: null, done: false, durationSec: 0 })),
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [validating, setValidating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;

  const doneCount = clips.filter((c) => c.done).length;
  const allDone = doneCount === PHRASES.length;
  const totalRecordedSec = clips.reduce((sum, c) => sum + c.durationSec, 0);

  const clearRecordingTimers = useCallback(() => {
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    clearRecordingTimers();
    audioRef.current?.pause();
    mediaRef.current?.stop();
  }, [clearRecordingTimers]);

  const stopRecording = useCallback(() => {
    clearRecordingTimers();
    const mr = mediaRef.current;
    if (mr && mr.state !== "inactive") {
      mr.stop();
    }
    setRecording(false);
    setRecordingElapsedSec(0);
  }, [clearRecordingTimers]);

  const acceptClip = useCallback(
    (blob: Blob, idx: number, durationSec: number) => {
      const url = URL.createObjectURL(blob);
      setClips((prev) => {
        const next = [...prev];
        if (next[idx]?.url) URL.revokeObjectURL(next[idx]!.url!);
        next[idx] = { blob, url, done: true, durationSec };
        return next;
      });
      setStatusMessage(`Phrase ${idx + 1} of ${PHRASES.length} recorded`);
      toast({ title: "Great recording", description: `Phrase ${idx + 1} saved.` });
      if (idx < PHRASES.length - 1) {
        setActiveIdx(idx + 1);
        setStatusMessage(`Next: phrase ${idx + 2} of ${PHRASES.length}`);
      }
    },
    [toast],
  );

  const startRecording = useCallback(async () => {
    if (!caregiverConsentAt) {
      toast({
        title: "Consent required",
        description: "Enable caregiver consent before recording.",
        variant: "destructive",
      });
      return;
    }
    audioRef.current?.pause();
    audioRef.current = null;

    let stream: MediaStream | null = null;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: ENROLL_AUDIO_CONSTRAINTS,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      const mr = createEnrollmentRecorder(stream);
      const captureStream = stream;
      const idxAtStart = activeIdxRef.current;
      chunksRef.current = [];

      mr.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      mr.onerror = () => {
        clearRecordingTimers();
        captureStream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setRecordingElapsedSec(0);
        toast({
          title: "Recording failed",
          description: "Try again, or use a headset mic.",
          variant: "destructive",
        });
      };
      mr.onstop = () => {
        clearRecordingTimers();
        captureStream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setRecordingElapsedSec(0);

        const type = mr.mimeType || chunksRef.current[0]?.type || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];

        void (async () => {
          setValidating(true);
          setStatusMessage("Checking recording quality…");
          try {
            const quality = await assessEnrollmentClip(blob);
            if (!quality.ok) {
              toast({
                title: "Please re-record",
                description: quality.reason,
                variant: "destructive",
              });
              setStatusMessage(quality.reason);
              return;
            }
            acceptClip(blob, idxAtStart, quality.durationSec);
          } finally {
            setValidating(false);
          }
        })();
      };

      mediaRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordingElapsedSec(0);
      setStatusMessage(`Recording phrase ${idxAtStart + 1} of ${PHRASES.length}`);

      const startedAt = Date.now();
      tickTimerRef.current = setInterval(() => {
        setRecordingElapsedSec(Math.min(MAX_RECORDING_MS / 1000, (Date.now() - startedAt) / 1000));
      }, 200);
      maxTimerRef.current = setTimeout(() => {
        if (mediaRef.current?.state === "recording") {
          mediaRef.current.stop();
          toast({
            title: "Time limit reached",
            description: `Clips stop at ${MAX_RECORDING_MS / 1000} seconds.`,
          });
        }
      }, MAX_RECORDING_MS);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      clearRecordingTimers();
      toast({
        title: "Microphone unavailable",
        description: "Allow microphone access, then try again with headphones if you hear echo.",
        variant: "destructive",
      });
    }
  }, [acceptClip, caregiverConsentAt, clearRecordingTimers, toast]);

  const reRecord = useCallback((idx: number) => {
    audioRef.current?.pause();
    audioRef.current = null;
    setClips((prev) => {
      const next = [...prev];
      if (next[idx]?.url) URL.revokeObjectURL(next[idx]!.url!);
      next[idx] = { blob: null, url: null, done: false, durationSec: 0 };
      return next;
    });
    setActiveIdx(idx);
    setStatusMessage(`Re-record phrase ${idx + 1} of ${PHRASES.length}`);
  }, []);

  const playClip = useCallback(
    (url: string) => {
      audioRef.current?.pause();
      const a = new Audio(url);
      a.volume = 1;
      audioRef.current = a;
      a.onended = () => {
        if (audioRef.current === a) audioRef.current = null;
      };
      a.onerror = () => {
        if (audioRef.current === a) audioRef.current = null;
        toast({
          title: "Could not play clip",
          description: "Re-record this phrase — the file may be incomplete.",
          variant: "destructive",
        });
      };
      void a.play().catch(() => {
        toast({
          title: "Could not play clip",
          description: "Re-record this phrase — the file may be incomplete.",
          variant: "destructive",
        });
      });
    },
    [toast],
  );

  const submitEnrollment = useCallback(async () => {
    if (!allDone) return;
    setSubmitting(true);
    try {
      // Convert browser recordings (usually webm) to WAV — voice-service loads via soundfile,
      // not torchcodec/FFmpeg, so non-WAV uploads fail enrollment.
      const clipPayloads = await Promise.all(
        clips.map(async (c, i) => {
          const wav = await blobToWav(c.blob!);
          const b64 = await blobToBase64(wav);
          return { audioBase64: b64, mimeType: "audio/wav" as const, text: PHRASES[i] };
        }),
      );

      const res = await fetch(api.voiceEnroll.path, {
        method: api.voiceEnroll.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId,
          clips: clipPayloads,
          defaultTone: selectedTone,
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        if (res.status === 413) {
          throw new Error(
            "Recordings are too large for the server. Re-record shorter clips (under ~20s each), then try Save again.",
          );
        }
        throw new Error(err.message ?? `Enrollment failed (${res.status})`);
      }

      const data = (await res.json()) as {
        enrollmentId: string;
        clipCount: number;
        finetuneJobId?: string | null;
      };
      onEnrolled(data.enrollmentId, data.clipCount, selectedTone, data.finetuneJobId ?? null);
      setStep("tone");
      setStatusMessage("Voice enrolled. Choose a speaking tone.");
    } catch (err) {
      toast({
        title: "Enrollment failed",
        description: err instanceof Error ? err.message : "Could not save voice enrollment.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  }, [allDone, clips, childId, onEnrolled, selectedTone, toast]);

  const previewTone = useCallback(async () => {
    if (previewPlaying) return;
    setPreviewPlaying(true);
    let url: string | null = null;
    try {
      const res = await fetch(api.voiceSpeak.path, {
        method: api.voiceSpeak.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId,
          text: "Hello! This is what my voice sounds like with this tone.",
          emotion: selectedTone,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? "Preview failed");
      }
      const blob = await res.blob();
      url = URL.createObjectURL(blob);
      const a = new Audio(url);
      const revoke = () => {
        if (url) URL.revokeObjectURL(url);
        setPreviewPlaying(false);
      };
      a.onended = revoke;
      a.onerror = revoke;
      await a.play();
    } catch (err) {
      if (url) URL.revokeObjectURL(url);
      toast({
        title: "Preview unavailable",
        description: err instanceof Error ? err.message : "Voice service may not be running.",
        variant: "destructive",
      });
      setPreviewPlaying(false);
    }
  }, [childId, selectedTone, previewPlaying, toast]);

  const maxSec = MAX_RECORDING_MS / 1000;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className="bg-card border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-enroll-title"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b bg-muted/30">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
              <Mic className="text-primary w-5 h-5" strokeWidth={1.8} />
            </div>
            <div>
              <h2 id="voice-enroll-title" className="font-semibold text-lg">
                Voice Enrollment
              </h2>
              <p className="text-xs text-muted-foreground">
                {step === "phrases"
                  ? `Record ${PHRASES.length} phrases to build your voice model`
                  : "Pick a default speaking tone"}
              </p>
              {step === "phrases" ? (
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tip: record in a quiet room close to the mic — background noise is no
                  longer filtered out, so a clean room gives a much better voice match.
                </p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose(selectedTone)}
            className="text-muted-foreground hover:text-foreground text-xl leading-none px-2 py-1"
            aria-label="Close voice enrollment"
          >
            ×
          </button>
        </div>

        <div className="p-6 space-y-6">
          <p className="text-xs text-muted-foreground rounded-xl border border-border bg-muted/20 px-3 py-2">
            Recordings are sent over HTTPS. You can delete this enrollment anytime in Configuration.
            Raw clips are used to build a voice model; only caregivers with access to this child can enroll.
          </p>

          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {statusMessage}
          </div>

          {step === "phrases" && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">
                    {doneCount} of {PHRASES.length} recorded
                  </span>
                  {currentEnrollmentId && (
                    <span className="text-xs text-muted-foreground">
                      Re-enrolling (was {currentEnrollmentClipCount ?? "?"} clips)
                    </span>
                  )}
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${(doneCount / PHRASES.length) * 100}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {totalRecordedSec.toFixed(0)}s of ~{FINETUNE_TARGET_SECONDS}s recorded — enough audio also
                  starts a background upgrade to a more accurate cloned voice.
                </p>
              </div>

              <div className="space-y-3" role="list">
                {PHRASES.map((phrase, i) => {
                  const clip = clips[i]!;
                  const isActive = i === activeIdx;
                  return (
                    <div
                      key={i}
                      role="listitem"
                      className={`rounded-xl border p-4 transition-all ${
                        isActive
                          ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                          : "border-border bg-background"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={recording || validating}
                        onClick={() => setActiveIdx(i)}
                        className="w-full text-left flex items-start gap-3 disabled:opacity-60"
                        aria-current={isActive ? "true" : undefined}
                        aria-label={`Phrase ${i + 1}${clip.done ? ", recorded" : ""}${isActive ? ", selected" : ""}`}
                      >
                        <div className="flex-shrink-0 mt-0.5">
                          {clip.done ? (
                            <CheckCircle2 className="w-5 h-5 text-green-500" aria-hidden />
                          ) : (
                            <div
                              className={`w-5 h-5 rounded-full border-2 flex items-center justify-center text-xs font-bold ${
                                isActive
                                  ? "border-primary text-primary"
                                  : "border-muted-foreground/40 text-muted-foreground/40"
                              }`}
                            >
                              {i + 1}
                            </div>
                          )}
                        </div>
                        <p
                          className={`text-sm flex-1 min-w-0 ${
                            isActive ? "text-foreground font-medium" : "text-muted-foreground"
                          }`}
                        >
                          &ldquo;{phrase}&rdquo;
                        </p>
                      </button>
                      {clip.done && (
                        <div className="flex items-center gap-2 mt-2 ml-8">
                          <button
                            type="button"
                            onClick={() => playClip(clip.url!)}
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            <Play className="w-3 h-3" /> Play back
                          </button>
                          <span className="text-muted-foreground/40">·</span>
                          <button
                            type="button"
                            onClick={() => reRecord(i)}
                            disabled={recording}
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" /> Re-record
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t">
                {!recording ? (
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    disabled={clips[activeIdx]?.done || !caregiverConsentAt || validating}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 hover:opacity-90"
                  >
                    {validating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Checking…
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        {clips[activeIdx]?.done ? "Recorded" : `Record phrase ${activeIdx + 1}`}
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium animate-pulse"
                  >
                    <MicOff className="w-4 h-4" />
                    Stop · {recordingElapsedSec.toFixed(0)}/{maxSec}s
                  </button>
                )}

                {clips[activeIdx]?.done && activeIdx < PHRASES.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setActiveIdx((i) => i + 1)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-primary text-primary text-sm font-medium hover:bg-primary/5"
                  >
                    Next phrase <ChevronRight className="w-4 h-4" />
                  </button>
                )}

                {allDone && (
                  <button
                    type="button"
                    onClick={() => void submitEnrollment()}
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-green-600 text-white text-sm font-medium disabled:opacity-60 hover:bg-green-700 ml-auto"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Building voice model…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" /> Save enrollment
                      </>
                    )}
                  </button>
                )}
              </div>
            </>
          )}

          {step === "tone" && (
            <>
              <p className="text-sm text-muted-foreground">
                Your voice is enrolled. Pick a default tone — you can change this any time in Configuration.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {TONE_PRESETS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTone(t.id)}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      selectedTone === t.id
                        ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                        : "border-border hover:border-primary/40"
                    }`}
                  >
                    <div className="text-2xl mb-1">{t.emoji}</div>
                    <div className="text-sm font-semibold">{t.label}</div>
                    <div className="text-xs text-muted-foreground leading-tight mt-0.5">{t.description}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => void previewTone()}
                  disabled={previewPlaying}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-primary text-primary text-sm font-medium hover:bg-primary/5 disabled:opacity-50"
                >
                  {previewPlaying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Playing…
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" /> Preview tone
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onClose(selectedTone)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 ml-auto"
                >
                  Done — use {TONE_PRESETS.find((t) => t.id === selectedTone)?.label} tone
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export { PHRASES };

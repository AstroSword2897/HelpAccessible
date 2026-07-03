import { useState, useRef, useCallback } from "react";
import { Mic, MicOff, RotateCcw, Play, CheckCircle2, ChevronRight, Loader2, Volume2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { blobToBase64 } from "@/lib/audioStitch";
import { api } from "@shared/routes";
import type { VoiceTone } from "@shared/schema";

const PHRASES = [
  "The quick brown fox jumps over the lazy dog.",
  "Hello there — it's wonderful to hear your voice.",
  "I would like some help please, can you come over here?",
  "One, two, three, four, five, six, seven, eight, nine, ten.",
  "The sun is bright and the sky is very blue today.",
  "I feel happy when I hear a kind and friendly voice.",
  "Good morning, good afternoon, and good evening to you.",
  "Please and thank you are the kindest words to say.",
] as const;

export type TonePreset = {
  id: VoiceTone;
  label: string;
  description: string;
  emoji: string;
};

export const TONE_PRESETS: TonePreset[] = [
  { id: "neutral", label: "Neutral", description: "Balanced, everyday speech",    emoji: "💬" },
  { id: "calm",    label: "Calm",    description: "Slower, soothing delivery",     emoji: "😌" },
  { id: "happy",   label: "Happy",   description: "Upbeat and warm",               emoji: "😊" },
  { id: "serious", label: "Serious", description: "Clear, measured tone",          emoji: "🎯" },
  { id: "excited", label: "Excited", description: "Energetic and lively",          emoji: "🌟" },
  { id: "whisper", label: "Whisper", description: "Soft and gentle delivery",      emoji: "🤫" },
  { id: "warm",    label: "Warm",    description: "Friendly and reassuring",       emoji: "🤗" },
  { id: "playful", label: "Playful", description: "Light, fun-sounding speech",    emoji: "🎈" },
];

type ClipState = { blob: Blob | null; url: string | null; done: boolean };

type Props = {
  childId: number;
  caregiverConsentAt: string | undefined;
  currentEnrollmentClipCount?: number;
  currentEnrollmentId?: string | null;
  initialTone?: VoiceTone;
  onEnrolled: (enrollmentId: string, clipCount: number) => void;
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
    PHRASES.map(() => ({ blob: null, url: null, done: false })),
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const [recording, setRecording] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const doneCount = clips.filter((c) => c.done).length;
  const allDone = doneCount === PHRASES.length;

  const startRecording = useCallback(async () => {
    if (!caregiverConsentAt) {
      toast({ title: "Consent required", description: "Enable caregiver consent before recording.", variant: "destructive" });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        chunksRef.current = [];
        const url = URL.createObjectURL(blob);
        setClips((prev) => {
          const next = [...prev];
          if (next[activeIdx]?.url) URL.revokeObjectURL(next[activeIdx]!.url!);
          next[activeIdx] = { blob, url, done: true };
          return next;
        });
      };
      mediaRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      toast({ title: "Microphone unavailable", description: "Allow microphone access to record.", variant: "destructive" });
    }
  }, [activeIdx, caregiverConsentAt, toast]);

  const stopRecording = useCallback(() => {
    mediaRef.current?.stop();
    setRecording(false);
  }, []);

  const reRecord = useCallback((idx: number) => {
    setClips((prev) => {
      const next = [...prev];
      if (next[idx]?.url) URL.revokeObjectURL(next[idx]!.url!);
      next[idx] = { blob: null, url: null, done: false };
      return next;
    });
    setActiveIdx(idx);
  }, []);

  const playClip = useCallback((url: string) => {
    audioRef.current?.pause();
    const a = new Audio(url);
    audioRef.current = a;
    a.play().catch(() => {});
  }, []);

  const submitEnrollment = useCallback(async () => {
    if (!allDone) return;
    setSubmitting(true);
    try {
      const clipPayloads = await Promise.all(
        clips.map(async (c) => {
          const b64 = await blobToBase64(c.blob!);
          const mime = c.blob!.type.includes("webm")
            ? ("audio/webm" as const)
            : c.blob!.type.includes("wav")
              ? ("audio/wav" as const)
              : c.blob!.type.includes("ogg")
                ? ("audio/ogg" as const)
                : ("audio/mp4" as const);
          return { audioBase64: b64, mimeType: mime };
        }),
      );

      const res = await fetch(api.voiceEnroll.path, {
        method: api.voiceEnroll.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childId, clips: clipPayloads }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? `Enrollment failed (${res.status})`);
      }

      const data = (await res.json()) as { enrollmentId: string; clipCount: number };
      onEnrolled(data.enrollmentId, data.clipCount);
      setStep("tone");
    } catch (err) {
      toast({
        title: "Enrollment failed",
        description: err instanceof Error ? err.message : "Could not save voice enrollment.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  }, [allDone, clips, childId, onEnrolled, toast]);

  const previewTone = useCallback(async () => {
    if (previewPlaying) return;
    setPreviewPlaying(true);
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
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      a.onended = () => { URL.revokeObjectURL(url); setPreviewPlaying(false); };
      a.onerror = () => { URL.revokeObjectURL(url); setPreviewPlaying(false); };
      await a.play();
    } catch (err) {
      toast({
        title: "Preview unavailable",
        description: err instanceof Error ? err.message : "Voice service may not be running.",
        variant: "destructive",
      });
      setPreviewPlaying(false);
    }
  }, [childId, selectedTone, previewPlaying, toast]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-card border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b bg-muted/30">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
              <Mic className="text-primary w-5 h-5" strokeWidth={1.8} />
            </div>
            <div>
              <h2 className="font-semibold text-lg">Voice Enrollment</h2>
              <p className="text-xs text-muted-foreground">
                {step === "phrases"
                  ? `Record ${PHRASES.length} phrases to build your voice model`
                  : "Pick a default speaking tone"}
              </p>
            </div>
          </div>
          <button
            onClick={() => onClose(selectedTone)}
            className="text-muted-foreground hover:text-foreground text-xl leading-none px-2 py-1"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="p-6 space-y-6">
          {step === "phrases" && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{doneCount} of {PHRASES.length} recorded</span>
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
              </div>

              <div className="space-y-3">
                {PHRASES.map((phrase, i) => {
                  const clip = clips[i]!;
                  const isActive = i === activeIdx;
                  return (
                    <div
                      key={i}
                      onClick={() => { if (!recording) setActiveIdx(i); }}
                      className={`rounded-xl border p-4 cursor-pointer transition-all ${isActive ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "border-border bg-background hover:border-primary/40"}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex-shrink-0 mt-0.5">
                          {clip.done ? (
                            <CheckCircle2 className="w-5 h-5 text-green-500" />
                          ) : (
                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center text-xs font-bold ${isActive ? "border-primary text-primary" : "border-muted-foreground/40 text-muted-foreground/40"}`}>
                              {i + 1}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm ${isActive ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                            "{phrase}"
                          </p>
                          {clip.done && (
                            <div className="flex items-center gap-2 mt-2">
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); playClip(clip.url!); }}
                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              >
                                <Play className="w-3 h-3" /> Play back
                              </button>
                              <span className="text-muted-foreground/40">·</span>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); reRecord(i); }}
                                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                              >
                                <RotateCcw className="w-3 h-3" /> Re-record
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2 border-t">
                {!recording ? (
                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={clips[activeIdx]?.done || !caregiverConsentAt}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 hover:opacity-90"
                  >
                    <Mic className="w-4 h-4" />
                    {clips[activeIdx]?.done ? "Recorded" : `Record phrase ${activeIdx + 1}`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium animate-pulse"
                  >
                    <MicOff className="w-4 h-4" />
                    Stop recording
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
                    onClick={submitEnrollment}
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-green-600 text-white text-sm font-medium disabled:opacity-60 hover:bg-green-700 ml-auto"
                  >
                    {submitting ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> Building voice model…</>
                    ) : (
                      <><CheckCircle2 className="w-4 h-4" /> Save enrollment</>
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
                    className={`rounded-xl border p-3 text-left transition-all ${selectedTone === t.id ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "border-border hover:border-primary/40"}`}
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
                  onClick={previewTone}
                  disabled={previewPlaying}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-primary text-primary text-sm font-medium hover:bg-primary/5 disabled:opacity-50"
                >
                  {previewPlaying ? (
                    <><Loader2 className="w-4 h-4 animate-spin" /> Playing…</>
                  ) : (
                    <><Volume2 className="w-4 h-4" /> Preview tone</>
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

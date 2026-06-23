import { useState, useEffect, useRef } from "react";
import { Link } from "wouter";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { useAdaptiveState } from "@/hooks/use-adaptive-state";
import { useActiveChild } from "@/hooks/use-active-child";
import { useVoiceSampleUpload } from "@/hooks/use-voice-sample-upload";
import { useVoiceSampleDelete } from "@/hooks/use-voice-sample-delete";
import { useSkillAssessment, useSubmitSkillAssessment } from "@/hooks/use-skill-assessment";
import { useToast } from "@/hooks/use-toast";
import { Save, UserCircle, SlidersHorizontal, FileCheck, ArrowRight, MessageSquare, Mic, Volume2, BrainCircuit } from "lucide-react";
import {
  COMMUNICATION_CARD_COPY,
  COMMUNICATION_ICON_PRESET_IDS,
  COMMUNICATION_INTENTS,
  COMMUNICATION_INTENT_TITLES,
  normalizeCommunicationBoard,
  resolvedIconId,
} from "@shared/communicationBoard";
import { CommunicationIntentIconPreview } from "@/lib/communicationIcons";
import { api } from "@shared/routes";
import type {
  AssessmentDomainScores,
  CommunicationBoardSettings,
  CommunicationIntentKey,
  VoiceCloneTtsMode,
} from "@shared/schema";

const ASSESSMENT_DOMAIN_KEYS: (keyof AssessmentDomainScores)[] = [
  "communication",
  "social",
  "adaptive",
  "play",
  "physical",
  "advanced",
];

const DOMAIN_LABELS: Record<string, string> = {
  communication: "Communication",
  social: "Social",
  adaptive: "Adaptive / self-help",
  play: "Play",
  physical: "Physical & sensory-motor",
  advanced: "Advanced (executive function)",
};

const SUPPORT_LEVEL_LABELS: Record<number, string> = {
  1: "Level 1: Requiring support",
  2: "Level 2: Requiring substantial support",
  3: "Level 3: Requiring very substantial support",
};

export default function Configuration() {
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const { data: profile, isLoading } = useChildProfile(activeChildId);
  const { data: adaptiveState } = useAdaptiveState(profile?.id ?? null);
  const { mutate: updateProfile, isPending } = useUpdateChildProfile();
  const { data: latestAssessment, isLoading: assessmentLoading } = useSkillAssessment(activeChildId);
  const { mutateAsync: submitAssessment, isPending: assessmentSaving } = useSubmitSkillAssessment();
  const { mutateAsync: uploadVoiceSample, isPending: voiceUploading } = useVoiceSampleUpload(activeChildId);
  const { mutateAsync: deleteVoiceSampleMutation, isPending: voiceDeleting } = useVoiceSampleDelete(activeChildId);
  const { toast } = useToast();
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    theme: "playful",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: {
      sound: true,
      vibration: true,
      visualFeedback: true,
    },
    voiceConsentChecked: false,
    communicationBoard: normalizeCommunicationBoard({}) as CommunicationBoardSettings,
  });

  const [assessmentForm, setAssessmentForm] = useState<{
    domainScores: AssessmentDomainScores;
    supportLevel: number;
    recommendedComplexity: number;
  }>({
    domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
    supportLevel: 2,
    recommendedComplexity: 2,
  });

  useEffect(() => {
    if (profile) {
      const board = normalizeCommunicationBoard(profile.communicationBoard);
      setFormData({
        name: profile.name,
        theme: profile.theme,
        complexityLevel: profile.complexityLevel,
        interfaceType: profile.interfaceType,
        sensoryPreferences: {
          sound: profile.sensoryPreferences?.sound ?? true,
          vibration: profile.sensoryPreferences?.vibration ?? true,
          visualFeedback: profile.sensoryPreferences?.visualFeedback ?? true,
        },
        voiceConsentChecked: Boolean(board.voice?.caregiverConsentAt),
        communicationBoard: board,
      });
    }
  }, [profile]);

  // Instant preview of theme choice (without needing to Save).
  // On exit, restore the saved profile theme.
  useEffect(() => {
    const root = document.documentElement;
    const next = formData.theme === "calm" ? "calm" : "playful";
    root.classList.toggle("theme-calm", next === "calm");
    root.classList.toggle("theme-playful", next === "playful");
    root.dataset.visualTheme = next;

    return () => {
      const saved = profile?.theme === "calm" ? "calm" : "playful";
      root.classList.toggle("theme-calm", saved === "calm");
      root.classList.toggle("theme-playful", saved === "playful");
      root.dataset.visualTheme = saved;
    };
  }, [formData.theme, profile?.theme]);

  useEffect(() => {
    if (latestAssessment) {
      setAssessmentForm({
        domainScores: latestAssessment.domainScores,
        supportLevel: latestAssessment.supportLevel,
        recommendedComplexity: latestAssessment.recommendedComplexity,
      });
    }
  }, [latestAssessment]);

  const previewBoard = normalizeCommunicationBoard(formData.communicationBoard);

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const s = r.result as string;
        resolve(s.split(",")[1] ?? "");
      };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  async function startVoiceRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        chunksRef.current = [];
        try {
          const b64 = await blobToBase64(blob);
          const mime: "audio/webm" | "audio/mp4" = blob.type.includes("webm") ? "audio/webm" : "audio/mp4";
          await uploadVoiceSample({ audioBase64: b64, mimeType: mime });
          toast({ title: "Voice sample saved", description: "Reference audio is stored for future neural TTS." });
        } catch (err) {
          toast({
            title: "Upload failed",
            description: err instanceof Error ? err.message : "Could not upload",
            variant: "destructive",
          });
        }
      };
      mediaRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      toast({
        title: "Microphone unavailable",
        description: "Allow microphone access to record a sample.",
        variant: "destructive",
      });
    }
  }

  function stopVoiceRecording() {
    mediaRef.current?.stop();
    setRecording(false);
  }


  async function removeVoiceSample() {
    try {
      await deleteVoiceSampleMutation();
      toast({ title: "Voice sample removed", description: "Stored reference audio was deleted." });
    } catch (err) {
      toast({
        title: "Delete failed",
        description: err instanceof Error ? err.message : "Could not delete voice sample",
        variant: "destructive",
      });
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { voiceConsentChecked, communicationBoard: prevBoard, ...rest } = formData;
    const communicationBoard = normalizeCommunicationBoard({
      ...prevBoard,
      voice: {
        ...formData.communicationBoard.voice,
        ttsMode: (formData.communicationBoard.voice?.ttsMode ?? "off") as VoiceCloneTtsMode,
        caregiverConsentAt: voiceConsentChecked
          ? formData.communicationBoard.voice?.caregiverConsentAt ?? new Date().toISOString()
          : undefined,
      },
    });
    updateProfile({ ...rest, communicationBoard, childId: profile?.id }, {
      onSuccess: () => {
        toast({
          title: "Profile Updated",
          description: "Changes have been saved successfully.",
        });
      },
      onError: (err) => {
        toast({
          title: "Error",
          description: err.message,
          variant: "destructive",
        });
      }
    });
  };

  const handleSaveAssessment = async () => {
    if (!profile?.id) {
      toast({ title: "No profile", description: "Load configuration with an active child profile.", variant: "destructive" });
      return;
    }
    try {
      await submitAssessment({
        childId: profile.id,
        domainScores: assessmentForm.domainScores,
        supportLevel: assessmentForm.supportLevel,
        recommendedComplexity: assessmentForm.recommendedComplexity,
      });
      updateProfile(
        { complexityLevel: assessmentForm.recommendedComplexity, childId: profile.id },
        {
          onSuccess: () => {
            toast({
              title: "Skill assessment updated",
              description: "Spectrum placement and tablet complexity have been saved.",
            });
          },
          onError: (e) => {
            toast({ title: "Error", description: e.message, variant: "destructive" });
          },
        },
      );
    } catch (e) {
      toast({
        title: "Error",
        description: e instanceof Error ? e.message : "Could not save assessment.",
        variant: "destructive",
      });
    }
  };

  if (isLoading) return <DashboardLayout><div className="animate-spin w-8 h-8 border-2 border-primary rounded-full mx-auto mt-20"></div></DashboardLayout>;

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto">
        <div className="mb-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <h1 className="text-3xl font-display font-bold text-foreground">Configuration</h1>
              <p className="text-muted-foreground mt-1">
                Child profile, spectrum placement from skill assessment, tablet complexity, theme, and sensory preferences
                for {activeChild?.name ?? "the active child"}.
              </p>
            </div>
            <label className="flex flex-col gap-2 text-sm text-muted-foreground min-w-56">
              <span>Child context</span>
              <select
                value={activeChildId ?? ""}
                onChange={(e) => setActiveChildId(Number(e.target.value))}
                className="h-11 rounded-xl border bg-card px-3 text-foreground"
                disabled={children.length === 0}
              >
                {children.length === 0 ? (
                  <option value="">No child profiles</option>
                ) : (
                  children.map((child) => (
                    <option key={child.id} value={child.id}>
                      {child.name}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Profile Card */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <UserCircle className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="font-semibold text-lg">Basic Information</h2>
            </div>
            <div className="p-6">
              <label className="block text-sm font-medium mb-2">Child's Name</label>
              <input 
                type="text" 
                value={formData.name}
                onChange={e => setFormData({...formData, name: e.target.value})}
                className="w-full px-4 py-3 rounded-xl border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                required
              />
            </div>
          </div>

          {/* Experience Card */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <SlidersHorizontal className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="font-semibold text-lg">Tablet Experience</h2>
            </div>
            
            <div className="p-6 space-y-6">
              <div>
                <label className="block text-sm font-medium mb-3">Visual Theme</label>
                <div className="grid grid-cols-2 gap-4">
                  <label className={`
                    border-2 rounded-xl p-4 cursor-pointer transition-all
                    ${formData.theme === 'playful' ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}
                  `}>
                    <input type="radio" name="theme" value="playful" className="sr-only" 
                      checked={formData.theme === 'playful'} onChange={() => setFormData({...formData, theme: 'playful'})} 
                    />
                    <div className="font-semibold text-primary mb-1">Playful</div>
                    <div className="text-sm text-muted-foreground">High contrast, vibrant colors.</div>
                  </label>
                  
                  <label className={`
                    border-2 rounded-xl p-4 cursor-pointer transition-all
                    ${formData.theme === 'calm' ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}
                  `}>
                    <input type="radio" name="theme" value="calm" className="sr-only" 
                      checked={formData.theme === 'calm'} onChange={() => setFormData({...formData, theme: 'calm'})} 
                    />
                    <div className="font-semibold text-teal-600 mb-1">Calm</div>
                    <div className="text-sm text-muted-foreground">Muted colors, low sensory input.</div>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-3">Learning Complexity</label>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={1}
                  value={formData.complexityLevel}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      complexityLevel: Number(e.target.value),
                    })
                  }
                  className="w-full accent-primary"
                />
                <div className="mt-2 flex items-center justify-between text-sm text-muted-foreground">
                  <span>Level 1: foundational</span>
                  <span className="font-semibold text-foreground">
                    Level {formData.complexityLevel}
                  </span>
                  <span>Level 3: advanced</span>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-3">Interface Complexity</label>
                <select 
                  value={formData.interfaceType}
                  onChange={e => setFormData({...formData, interfaceType: e.target.value})}
                  className="w-full px-4 py-3 rounded-xl border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                >
                  <option value="simple">Simple (Communication Only)</option>
                  <option value="hybrid">Hybrid (Comm + Learning)</option>
                  <option value="advanced">Advanced (All Features)</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-3">Feedback Preferences</label>
                <div className="grid grid-cols-1 gap-3">
                  {[
                    {
                      key: "visualFeedback",
                      title: "Visual feedback",
                      description: "Show success and retry messages on the tablet.",
                    },
                    {
                      key: "sound",
                      title: "Sound",
                      description: "Reserve space for spoken or audio feedback.",
                    },
                    {
                      key: "vibration",
                      title: "Vibration",
                      description: "Reserve space for haptic feedback on supported devices.",
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-start justify-between gap-4 rounded-xl border border-border bg-background px-4 py-4"
                    >
                      <div>
                        <div className="font-medium">{item.title}</div>
                        <div className="text-sm text-muted-foreground">{item.description}</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={
                          formData.sensoryPreferences[
                            item.key as keyof typeof formData.sensoryPreferences
                          ]
                        }
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            sensoryPreferences: {
                              ...formData.sensoryPreferences,
                              [item.key]: e.target.checked,
                            },
                          })
                        }
                        className="mt-1 h-5 w-5 rounded border-border accent-primary"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* AAC communication board */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <MessageSquare className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="font-semibold text-lg">Child tablet — communication buttons</h2>
            </div>
            <div className="p-6 space-y-6">
              <p className="text-sm text-muted-foreground">
                Choose icons and optional short labels for each core message on the Talk screen. Order of buttons on the tablet can follow the skill assessment (lower domain scores surface first). Default text is shown if you leave a label blank.
              </p>
              <div className="space-y-5">
                {COMMUNICATION_INTENTS.map((intent) => (
                  <div
                    key={intent}
                    className="rounded-xl border border-border bg-background p-4 space-y-3"
                  >
                    <div className="font-medium text-foreground">
                      {COMMUNICATION_INTENT_TITLES[intent]}
                      <span className="text-muted-foreground font-normal text-sm ml-2">
                        (default: {COMMUNICATION_CARD_COPY[intent].defaultLabel})
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1.5">Icon</label>
                        <select
                          value={formData.communicationBoard.icons[intent] ?? ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            setFormData((prev) => {
                              const nextIcons = { ...prev.communicationBoard.icons };
                              if (v) nextIcons[intent] = v;
                              else delete nextIcons[intent];
                              return {
                                ...prev,
                                communicationBoard: { ...prev.communicationBoard, icons: nextIcons },
                              };
                            });
                          }}
                          className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm focus:ring-2 focus:ring-primary/20"
                        >
                          <option value="">App default</option>
                          {COMMUNICATION_ICON_PRESET_IDS.map((id) => (
                            <option key={id} value={id}>
                              {id.replace(/-/g, " ")}
                            </option>
                          ))}
                        </select>
                        <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                          <span>Preview:</span>
                          <CommunicationIntentIconPreview iconId={resolvedIconId(intent, previewBoard)} />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                          Button label <span className="font-normal">(optional, max 40 characters)</span>
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          placeholder={COMMUNICATION_CARD_COPY[intent].defaultLabel}
                          value={formData.communicationBoard.labels?.[intent] ?? ""}
                          onChange={(e) => {
                            const t = e.target.value;
                            setFormData((prev) => {
                              const nextLabels = { ...(prev.communicationBoard.labels ?? {}) };
                              if (t.trim()) nextLabels[intent] = t;
                              else delete nextLabels[intent];
                              const communicationBoard: CommunicationBoardSettings = {
                                ...prev.communicationBoard,
                                icons: { ...prev.communicationBoard.icons },
                                labels: Object.keys(nextLabels).length > 0 ? nextLabels : undefined,
                              };
                              return { ...prev, communicationBoard };
                            });
                          }}
                          className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                          Spoken phrase <span className="font-normal">(Speak button, optional)</span>
                        </label>
                        <input
                          type="text"
                          maxLength={200}
                          placeholder={COMMUNICATION_CARD_COPY[intent].message}
                          value={formData.communicationBoard.voice?.speakPhraseByIntent?.[intent] ?? ""}
                          onChange={(e) => {
                            const t = e.target.value;
                            setFormData((prev) => {
                              const vPrev = prev.communicationBoard.voice ?? {};
                              const nextPhrases = { ...(vPrev.speakPhraseByIntent ?? {}) };
                              if (t.trim()) nextPhrases[intent] = t;
                              else delete nextPhrases[intent];
                              const voice = {
                                ...vPrev,
                                ...(Object.keys(nextPhrases).length > 0 ? { speakPhraseByIntent: nextPhrases } : { speakPhraseByIntent: undefined }),
                              };
                              return {
                                ...prev,
                                communicationBoard: {
                                  ...prev.communicationBoard,
                                  voice,
                                },
                              };
                            });
                          }}
                          className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-4 mt-6">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <Volume2 className="w-5 h-5 text-primary" />
                  Voice enrollment & TTS
                </div>
                <p className="text-sm text-muted-foreground">
                  Store a short reference recording. Use <strong>Browser</strong> for Web Speech on the tablet, or <strong>Server</strong> when <code className="text-xs">VOICE_TTS_SERVICE_URL</code> points at the Coqui XTTS microservice (see <strong>docs/VOICE_COQUI_STACK.md</strong> and <strong>docs/VOICE.md</strong>).
                </p>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 rounded border-border accent-primary"
                    checked={formData.voiceConsentChecked}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, voiceConsentChecked: e.target.checked }))
                    }
                  />
                  <span className="text-sm">
                    I consent to storing a caregiver voice sample for this child&apos;s communication board (required before upload).
                  </span>
                </label>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                  Upload only a voice sample you have the right to use for this child. You can remove the sample at any time, and
                  this feature should not be used for impersonation, clinical claims, or emergencies.
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">Speak button output</label>
                  <select
                    value={formData.communicationBoard.voice?.ttsMode ?? "off"}
                    onChange={(e) => {
                      const v = e.target.value as VoiceCloneTtsMode;
                      setFormData((prev) => ({
                        ...prev,
                        communicationBoard: {
                          ...prev.communicationBoard,
                          voice: { ...prev.communicationBoard.voice, ttsMode: v },
                        },
                      }));
                    }}
                    className="w-full max-w-md rounded-xl border bg-background px-3 py-2.5 text-sm"
                  >
                    <option value="off">Off — hide Speak</option>
                    <option value="browser">Browser — Web Speech (works offline in many browsers)</option>
                    <option value="server">Server — neural clone (requires voice service)</option>
                  </select>
                </div>
                <p className="text-xs text-muted-foreground">
                  Voice sample status: {profile?.communicationBoard?.voice?.enrollmentStatus === "uploaded" ? "Uploaded" : "Not uploaded"}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {!recording ? (
                    <button
                      type="button"
                      onClick={startVoiceRecording}
                      disabled={!formData.voiceConsentChecked || voiceUploading}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
                    >
                      <Mic className="w-4 h-4" />
                      Record / replace sample
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVoiceRecording}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-medium"
                    >
                      Stop & upload
                    </button>
                  )}
                  {profile?.communicationBoard?.voice?.enrollmentStatus === "uploaded" && (
                    <>
                      <audio
                        controls
                        className="h-9 max-w-xs"
                        src={
                          profile?.id != null
                            ? `${api.communicationVoice.get.path}?${new URLSearchParams({ childId: String(profile.id) }).toString()}`
                            : api.communicationVoice.get.path
                        }
                        title="Reference voice"
                      />
                      <button
                        type="button"
                        onClick={removeVoiceSample}
                        disabled={voiceDeleting || voiceUploading || recording}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border bg-background text-sm font-medium disabled:opacity-50"
                      >
                        {voiceDeleting ? "Removing…" : "Remove sample"}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Skill assessment (spectrum placement) */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <FileCheck className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="font-semibold text-lg">Skill assessment (spectrum placement)</h2>
            </div>
            <div className="p-6 space-y-6">
              <p className="text-sm text-muted-foreground">
                These values come from the AuXel Skill Assessment and describe your child’s placement across communication, social, adaptive, and play domains on the autism spectrum. Edit them here to adjust support level and tablet complexity; the child tablet uses the recommended complexity for lessons and games.
              </p>

              {assessmentLoading ? (
                <div className="py-4 text-center text-muted-foreground text-sm">Loading assessment…</div>
              ) : !latestAssessment ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
                  <p className="text-muted-foreground mb-4">No assessment saved yet.</p>
                  <Link href="/assessment">
                    <button type="button" className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-medium flex items-center gap-2 mx-auto">
                      Run Skill Assessment <ArrowRight className="w-4 h-4" />
                    </button>
                  </Link>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-sm font-medium mb-3">Domain scores (1 = limited, 3 = strong)</label>
                    <div className="grid grid-cols-2 gap-4">
                      {ASSESSMENT_DOMAIN_KEYS.map((key) => (
                        <div key={key} className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3">
                          <span className="text-sm font-medium">{DOMAIN_LABELS[key]}</span>
                          <select
                            value={assessmentForm.domainScores[key]}
                            onChange={(e) =>
                              setAssessmentForm((prev) => ({
                                ...prev,
                                domainScores: {
                                  ...prev.domainScores,
                                  [key]: Number(e.target.value) as 1 | 2 | 3,
                                },
                              }))
                            }
                            className="rounded-lg border border-input bg-background px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20"
                          >
                            <option value={1}>1</option>
                            <option value={2}>2</option>
                            <option value={3}>3</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Support level</label>
                    <select
                      value={assessmentForm.supportLevel}
                      onChange={(e) =>
                        setAssessmentForm((prev) => ({
                          ...prev,
                          supportLevel: Number(e.target.value),
                        }))
                      }
                      className="w-full rounded-xl border bg-background px-4 py-3 text-foreground focus:ring-2 focus:ring-primary/20"
                    >
                      {[1, 2, 3].map((n) => (
                        <option key={n} value={n}>
                          {SUPPORT_LEVEL_LABELS[n]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-2">Recommended tablet complexity</label>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={1}
                      value={assessmentForm.recommendedComplexity}
                      onChange={(e) =>
                        setAssessmentForm((prev) => ({
                          ...prev,
                          recommendedComplexity: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-primary"
                    />
                    <p className="mt-1 text-sm text-muted-foreground">
                      Level {assessmentForm.recommendedComplexity} (used by the tablet)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveAssessment}
                    disabled={assessmentSaving}
                    className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-medium flex items-center gap-2 disabled:opacity-50"
                  >
                    {assessmentSaving ? "Saving…" : "Save assessment & apply to profile"}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <BrainCircuit className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="font-semibold text-lg">Adaptive engine baseline</h2>
            </div>
            <div className="p-6 space-y-5">
              <p className="text-sm text-muted-foreground">
                Theme, sensory preferences, interface complexity, and the skill assessment seed the adaptive model as
                baseline inputs. They do not directly decide tablet behavior. The live tablet behavior is generated from
                the current derived UI contract.
              </p>

              {!adaptiveState ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 text-sm text-muted-foreground">
                  Save a child profile and skill assessment to generate the current adaptive contract.
                </div>
              ) : (
                <>
                  <div className="grid gap-4 md:grid-cols-4">
                    <AdaptiveStat
                      label="Landscape"
                      value={adaptiveState.uiContract.landscape.replaceAll("_", " ")}
                    />
                    <AdaptiveStat
                      label="Visible Modes"
                      value={adaptiveState.uiContract.visibleModes.join(", ") || "None"}
                    />
                    <AdaptiveStat
                      label="Max Choices"
                      value={String(adaptiveState.uiContract.maxSimultaneousChoices)}
                    />
                    <AdaptiveStat
                      label="Stability"
                      value={adaptiveState.uiContract.metrics.stabilityIndex.toFixed(2)}
                    />
                  </div>

                  <div className="rounded-xl border border-border bg-background p-4">
                    <div className="text-sm font-medium text-foreground">Current interpretation</div>
                    <div className="mt-3 grid gap-3 text-sm text-muted-foreground md:grid-cols-2">
                      <div>
                        Allowed actions:{" "}
                        <span className="text-foreground">
                          {adaptiveState.uiContract.allowedActions.join(", ")}
                        </span>
                      </div>
                      <div>
                        Single focus:{" "}
                        <span className="text-foreground">
                          {adaptiveState.uiContract.singleFocus ? "On" : "Off"}
                        </span>
                      </div>
                      <div>
                        Transition gate:{" "}
                        <span className="text-foreground">
                          {adaptiveState.uiContract.transitionGate ? "On" : "Off"}
                        </span>
                      </div>
                      <div>
                        Cognitive load:{" "}
                        <span className="text-foreground">
                          {adaptiveState.uiContract.metrics.cognitiveLoadScore.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/20 px-4 py-3">
                    <p className="text-sm text-muted-foreground">
                      This view reflects the saved profile and assessment. Save changes above, then review the updated
                      rule trace and history.
                    </p>
                    <Link href="/dashboard/adaptive">
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                      >
                        Open adaptive explainability
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </Link>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button 
              type="submit" 
              disabled={isPending}
              className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold shadow-lg shadow-primary/25 hover:shadow-xl hover:-translate-y-0.5 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isPending ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div> : <Save className="w-5 h-5" />}
              {isPending ? "Saving..." : "Save Configuration"}
            </button>
          </div>
        </form>
      </div>
    </DashboardLayout>
  );
}

function AdaptiveStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-background px-4 py-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-2 text-base font-semibold text-foreground">{value}</div>
    </div>
  );
}

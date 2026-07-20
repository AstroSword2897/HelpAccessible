import { useState, useEffect, useRef } from "react";
import { Link } from "wouter";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { useAdaptiveState } from "@/hooks/use-adaptive-state";
import { useActiveChild } from "@/hooks/use-active-child";
import { useVoiceSampleDelete } from "@/hooks/use-voice-sample-delete";
import { useSkillAssessment, useSubmitSkillAssessment } from "@/hooks/use-skill-assessment";
import { useToast } from "@/hooks/use-toast";
import { Save, UserCircle, SlidersHorizontal, FileCheck, ArrowRight, MessageSquare, Volume2, BrainCircuit, Wand2, CheckCircle2, RotateCcw } from "lucide-react";
import { VoiceEnrollmentWizard, TONE_PRESETS } from "@/components/voice/VoiceEnrollmentWizard";
import type { VoiceTone } from "@shared/schema";
import {
  COMMUNICATION_CARD_COPY,
  COMMUNICATION_ICON_PRESET_IDS,
  COMMUNICATION_INTENTS,
  COMMUNICATION_INTENT_TITLES,
  normalizeCommunicationBoard,
  resolvedIconId,
} from "@shared/communicationBoard";
import {
  AAC_BOARD_CATALOG,
  FREQUENCY_TIER_LABELS,
  normalizeEnabledBoardIds,
  type AacFrequencyTier,
} from "@shared/communicationBoards";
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
  const { mutateAsync: deleteVoiceSampleMutation, isPending: voiceDeleting } = useVoiceSampleDelete(activeChildId);
  const { toast } = useToast();
  const [showEnrollWizard, setShowEnrollWizard] = useState(false);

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

  function handleWizardClose(chosenTone: VoiceTone) {
    setShowEnrollWizard(false);
    // Persist the chosen tone into local form state so it's saved on next Save press.
    setFormData((prev) => ({
      ...prev,
      communicationBoard: {
        ...prev.communicationBoard,
        voice: { ...prev.communicationBoard.voice, defaultTone: chosenTone },
      },
    }));
  }

  function handleWizardEnrolled(enrollmentId: string, clipCount: number) {
    // Update local form state with the new enrollment info.
    setFormData((prev) => ({
      ...prev,
      communicationBoard: {
        ...prev.communicationBoard,
        voice: {
          ...prev.communicationBoard.voice,
          enrollmentStatus: "uploaded" as const,
          enrollmentId,
          enrollmentClipCount: clipCount,
        },
      },
    }));
    toast({ title: "Voice enrolled", description: `${clipCount} phrases processed into your custom voice model.` });
  }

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
                    ${formData.theme === 'calm' ? 'border-teal-500 bg-teal-50/60' : 'border-border hover:border-teal-400/50'}
                  `}>
                    <input type="radio" name="theme" value="calm" className="sr-only"
                      checked={formData.theme === 'calm'} onChange={() => setFormData({...formData, theme: 'calm'})}
                    />
                    <div className="font-semibold text-teal-700 mb-1">Calm</div>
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

              <div className="rounded-xl border border-border bg-background p-4 space-y-4">
                <div>
                  <h3 className="font-medium text-foreground">Communication board packs</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Choose which boards appear in the child tablet dropdown, grouped by how often your child may need them.
                  </p>
                </div>
                {(["daily", "sometimes", "rare"] as AacFrequencyTier[]).map((tier) => (
                  <div key={tier} className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {FREQUENCY_TIER_LABELS[tier]}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {AAC_BOARD_CATALOG.filter((b) => b.frequencyTier === tier).map((board) => {
                        const enabled = (formData.communicationBoard.enabledBoardIds ??
                          normalizeEnabledBoardIds(undefined)) as string[];
                        const checked = enabled.includes(board.id);
                        return (
                          <label
                            key={board.id}
                            className="flex items-start gap-3 rounded-lg border border-border/60 p-3 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              className="mt-1 h-4 w-4 accent-primary"
                              checked={checked}
                              onChange={(e) => {
                                setFormData((prev) => {
                                  const current = prev.communicationBoard.enabledBoardIds ??
                                    normalizeEnabledBoardIds(undefined);
                                  const next = e.target.checked
                                    ? current.includes(board.id)
                                      ? current
                                      : [...current, board.id]
                                    : current.filter((id) => id !== board.id);
                                  return {
                                    ...prev,
                                    communicationBoard: {
                                      ...prev.communicationBoard,
                                      enabledBoardIds: normalizeEnabledBoardIds(next),
                                    },
                                  };
                                });
                              }}
                            />
                            <span>
                              <span className="font-medium text-sm">{board.title}</span>
                              <span className="block text-xs text-muted-foreground capitalize">
                                {board.owningModule} module
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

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
                  Record calibration phrases to build a custom voice model. Use <strong>Browser</strong> for Web Speech on the tablet, or <strong>Server</strong> when <code className="text-xs">VOICE_TTS_SERVICE_URL</code> points at the Coqui XTTS microservice.
                </p>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 rounded border-border accent-primary"
                    checked={formData.voiceConsentChecked}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setFormData((prev) => ({ ...prev, voiceConsentChecked: checked }));
                      if (checked && profile && !profile.communicationBoard?.voice?.caregiverConsentAt) {
                        const serverBoard = normalizeCommunicationBoard(profile.communicationBoard);
                        updateProfile({
                          childId: profile.id,
                          communicationBoard: normalizeCommunicationBoard({
                            ...serverBoard,
                            voice: {
                              ...serverBoard.voice,
                              caregiverConsentAt: new Date().toISOString(),
                            },
                          }),
                        });
                      }
                    }}
                  />
                  <span className="text-sm">
                    I consent to storing a caregiver voice sample for this child&apos;s communication board (required before recording).
                  </span>
                </label>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                  Record only a voice you have the right to use for this child. You can remove the enrollment at any time. Not for impersonation, clinical claims, or emergencies.
                </div>

                {/* Speak button output */}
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

                {/* Enrollment status */}
                {profile?.communicationBoard?.voice?.enrollmentStatus === "uploaded" ? (
                  <div className="rounded-xl border border-green-200 bg-green-50/60 dark:border-green-900 dark:bg-green-950/30 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-green-700 dark:text-green-400">
                      <CheckCircle2 className="w-4 h-4" />
                      Voice enrolled
                      {profile.communicationBoard.voice.enrollmentClipCount != null && (
                        <span className="font-normal text-muted-foreground">
                          ({profile.communicationBoard.voice.enrollmentClipCount} phrases)
                        </span>
                      )}
                    </div>

                    {/* Default tone selector */}
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground mb-2">Default speaking tone</label>
                      <div className="flex flex-wrap gap-2">
                        {TONE_PRESETS.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                communicationBoard: {
                                  ...prev.communicationBoard,
                                  voice: { ...prev.communicationBoard.voice, defaultTone: t.id as VoiceTone },
                                },
                              }))
                            }
                            className={`
                              inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all
                              ${(formData.communicationBoard.voice?.defaultTone ?? "neutral") === t.id
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border text-muted-foreground hover:border-primary/40"}
                            `}
                          >
                            <span>{t.emoji}</span> {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Playback of reference clip */}
                    <audio
                      controls
                      className="h-9 max-w-xs"
                      src={
                        profile.id != null
                          ? `${api.communicationVoice.get.path}?${new URLSearchParams({ childId: String(profile.id) }).toString()}`
                          : api.communicationVoice.get.path
                      }
                      title="Reference voice (first enrolled clip)"
                    />

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowEnrollWizard(true)}
                        disabled={!profile?.communicationBoard?.voice?.caregiverConsentAt || isPending}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-primary text-primary text-sm font-medium hover:bg-primary/5 disabled:opacity-50"
                      >
                        <RotateCcw className="w-4 h-4" /> Re-enroll voice
                      </button>
                      <button
                        type="button"
                        onClick={removeVoiceSample}
                        disabled={voiceDeleting}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border bg-background text-sm font-medium disabled:opacity-50"
                      >
                        {voiceDeleting ? "Removing…" : "Remove enrollment"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowEnrollWizard(true)}
                      disabled={!profile?.communicationBoard?.voice?.caregiverConsentAt || isPending}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 hover:opacity-90"
                    >
                      <Wand2 className="w-4 h-4" />
                      Start voice enrollment wizard
                    </button>
                    <p className="text-xs text-muted-foreground">8 guided phrases · 2–3 minutes</p>
                  </div>
                )}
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
                  <div className="grid gap-4 md:grid-cols-3">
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
      {showEnrollWizard && profile && (
        <VoiceEnrollmentWizard
          childId={profile.id}
          caregiverConsentAt={formData.communicationBoard.voice?.caregiverConsentAt}
          currentEnrollmentId={formData.communicationBoard.voice?.enrollmentId}
          currentEnrollmentClipCount={formData.communicationBoard.voice?.enrollmentClipCount}
          initialTone={(formData.communicationBoard.voice?.defaultTone as VoiceTone | undefined) ?? "neutral"}
          onEnrolled={handleWizardEnrolled}
          onClose={handleWizardClose}
        />
      )}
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

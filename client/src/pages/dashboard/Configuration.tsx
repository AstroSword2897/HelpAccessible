import { useState, useEffect, useRef } from "react";
import { AppliedSetting } from "@/components/assessment/AppliedSetting";
import { Link } from "wouter";
import { Stack } from "@/components/ui/stack";
import { ShowMore } from "@/components/ui/show-more";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { useAdaptiveState } from "@/hooks/use-adaptive-state";
import { useActiveChild } from "@/hooks/use-active-child";
import { useVoiceSampleDelete } from "@/hooks/use-voice-sample-delete";
import { useSkillAssessment, useSubmitSkillAssessment } from "@/hooks/use-skill-assessment";
import { useToast } from "@/hooks/use-toast";
import { COMPLEXITY_COUPLING_DISCLOSURE } from "@/lib/recommendationDisclosure";
import { LearnerProfilePanel } from "@/components/behavior/LearnerProfilePanel";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "@shared/instructional-safety/instructionalSupport";
import { Save, UserCircle, SlidersHorizontal, FileCheck, ArrowRight, MessageSquare, Volume2, BrainCircuit, Wand2, CheckCircle2, RotateCcw, AlertCircle, Lock } from "lucide-react";
import {
  useParentalControls,
  useSetParentalPin,
  useUpdateParentalControlsSettings,
} from "@/hooks/use-parental-controls";
import { PlaytimeSettingsCard } from "@/components/dashboard/PlaytimeSettingsCard";
import { VoiceEnrollmentWizard, TONE_PRESETS } from "@/components/voice/VoiceEnrollmentWizard";
import { PronunciationOverridesPanel } from "@/components/voice/PronunciationOverridesPanel";
import type { VoiceTone } from "@shared/schema";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import {
  AAC_BOARD_CATALOG,
  FREQUENCY_TIER_LABELS,
  normalizeEnabledBoardIds,
  type AacFrequencyTier,
} from "@shared/communicationBoards";
import { api } from "@shared/routes";
import type {
  AssessmentDomainScores,
  CommunicationBoardSettings,
  VoiceCloneTtsMode,
  ScreenTimeSettings,
} from "@shared/schema";
import { DEFAULT_SCREEN_TIME_SETTINGS } from "@shared/schema";
import { describeAllowedWindow, isValidHHMM } from "@shared/parentalControls";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { supportLevelLabel } from "@/lib/supportLevelCopy";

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

export default function Configuration() {
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const { data: profile, isLoading } = useChildProfile(activeChildId);
  const { data: adaptiveState } = useAdaptiveState(profile?.id ?? null);
  const { mutate: updateProfile, isPending } = useUpdateChildProfile();
  // Package 5: "Applying…" only for the complexity Apply, not for any other profile save in flight.
  const [applyingComplexity, setApplyingComplexity] = useState(false);
  const { data: parentalControls } = useParentalControls();
  const { mutate: setParentalPin, isPending: settingPin } = useSetParentalPin();
  const { mutate: updateParentalSettings, isPending: updatingParentalSettings } =
    useUpdateParentalControlsSettings();
  const [pinInput, setPinInput] = useState("");
  const [pinConfirmInput, setPinConfirmInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const { data: latestAssessment, isLoading: assessmentLoading } = useSkillAssessment(activeChildId);
  const { mutateAsync: submitAssessment, isPending: assessmentSaving } = useSubmitSkillAssessment();
  const { mutateAsync: deleteVoiceSampleMutation, isPending: voiceDeleting } = useVoiceSampleDelete(activeChildId);
  const { toast } = useToast();
  const [showEnrollWizard, setShowEnrollWizard] = useState(false);
  const [voiceHealth, setVoiceHealth] = useState<{
    configured: boolean;
    reachable: boolean;
    cuda?: boolean;
    mps?: boolean;
    device?: string;
    message?: string;
  } | null>(null);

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
    instructionalSupport: DEFAULT_INSTRUCTIONAL_SUPPORT,
    instructionalPilotOptIn: false,
    screenTimeSettings: DEFAULT_SCREEN_TIME_SETTINGS as ScreenTimeSettings,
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
        instructionalSupport: profile.instructionalSupport ?? DEFAULT_INSTRUCTIONAL_SUPPORT,
        instructionalPilotOptIn: profile.instructionalPilotOptIn ?? false,
        screenTimeSettings: profile.screenTimeSettings ?? DEFAULT_SCREEN_TIME_SETTINGS,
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

  useEffect(() => {
    let cancelled = false;
    let warmupStarted = false;
    const checkVoice = async () => {
      try {
        const res = await fetch(api.voiceHealth.path, { credentials: "include" });
        if (!res.ok) return;
        const body = (await res.json()) as {
          configured: boolean;
          reachable: boolean;
          cuda?: boolean;
          mps?: boolean;
          device?: string;
          message?: string;
        };
        if (!cancelled) setVoiceHealth(body);
        if (body.reachable && !warmupStarted) {
          warmupStarted = true;
          void fetch(api.voiceWarmup.path, { method: api.voiceWarmup.method, credentials: "include" });
        }
      } catch {
        if (!cancelled) {
          setVoiceHealth({
            configured: false,
            reachable: false,
            message: "Could not check voice service.",
          });
        }
      }
    };
    void checkVoice();
    const healthPoll = window.setInterval(() => void checkVoice(), 5_000);
    return () => {
      cancelled = true;
      window.clearInterval(healthPoll);
    };
  }, [activeChildId, profile?.communicationBoard?.voice?.enrollmentStatus]);

  const enrolled =
    (formData.communicationBoard.voice?.enrollmentStatus ??
      profile?.communicationBoard?.voice?.enrollmentStatus) === "uploaded";
  const effectiveTtsMode =
    formData.communicationBoard.voice?.ttsMode ??
    profile?.communicationBoard?.voice?.ttsMode ??
    "off";
  const voiceReady = voiceHealth?.reachable === true;
  const voiceStatusLabel = voiceHealth && !voiceHealth.configured
    ? "Service not configured"
    : voiceHealth && !voiceHealth.reachable
      ? "Service starting or unavailable"
      : !enrolled
        ? "Not enrolled"
      : effectiveTtsMode === "server"
        ? "Enrolled (Server)"
        : "Enrolled but Browser";
  const voiceStatusTone =
    voiceStatusLabel === "Enrolled (Server)"
      ? "border-green-200 bg-green-50/70 text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300"
      : voiceStatusLabel === "Service starting or unavailable" || voiceStatusLabel === "Service not configured"
        ? "border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        : voiceStatusLabel === "Enrolled but Browser"
          ? "border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200"
          : "border-border bg-muted/40 text-muted-foreground";

  async function removeVoiceSample() {
    try {
      await deleteVoiceSampleMutation();
      setFormData((prev) => ({
        ...prev,
        communicationBoard: {
          ...prev.communicationBoard,
          voice: {
            ...prev.communicationBoard.voice,
            enrollmentStatus: "none",
            enrollmentClipCount: undefined,
            referenceAudioUrl: null,
            ttsMode: "browser",
          },
        },
      }));
      toast({
        title: "Voice sample removed",
        description: "Cloned voice disabled. Tablet will use browser speech.",
      });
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

  function handleSetPin() {
    setPinError(null);
    if (pinInput.length < 4 || pinInput.length > 6 || !/^\d+$/.test(pinInput)) {
      setPinError("PIN must be 4-6 digits.");
      return;
    }
    if (pinInput !== pinConfirmInput) {
      setPinError("PINs don't match.");
      return;
    }
    setParentalPin(pinInput, {
      onSuccess: () => {
        setPinInput("");
        setPinConfirmInput("");
        toast({ title: "PIN saved", description: "The caregiver PIN has been updated." });
      },
      onError: (err) => setPinError(err.message),
    });
  }

  function handleTogglePinLockEnabled(enabled: boolean) {
    updateParentalSettings(enabled, {
      onError: (err) => {
        toast({ title: "Could not update", description: err.message, variant: "destructive" });
      },
    });
  }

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
              description: "Your skill check results and tablet level are saved.",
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
    setFormData((prev) => ({
      ...prev,
      communicationBoard: {
        ...prev.communicationBoard,
        voice: { ...prev.communicationBoard.voice, defaultTone: chosenTone },
      },
    }));
  }

  function handleWizardEnrolled(clipCount: number, defaultTone?: VoiceTone) {
    const nextVoice = {
      ...formData.communicationBoard.voice,
      enrollmentStatus: "uploaded" as const,
      enrollmentClipCount: clipCount,
      ttsMode: "server" as VoiceCloneTtsMode,
      ...(defaultTone ? { defaultTone } : {}),
      caregiverConsentAt:
        formData.communicationBoard.voice?.caregiverConsentAt ??
        profile?.communicationBoard?.voice?.caregiverConsentAt ??
        new Date().toISOString(),
    };
    setFormData((prev) => ({
      ...prev,
      voiceConsentChecked: true,
      communicationBoard: {
        ...prev.communicationBoard,
        voice: nextVoice,
      },
    }));
    if (profile?.id != null) {
      const board = normalizeCommunicationBoard({
        ...profile.communicationBoard,
        ...formData.communicationBoard,
        voice: nextVoice,
      });
      updateProfile(
        { childId: profile.id, communicationBoard: board },
        {
          onSuccess: () => {
            toast({
              title: "Voice enrolled — Server voice is on",
              description:
                "The tablet will use your cloned voice when the voice service is reachable. Otherwise it falls back to the device voice.",
            });
          },
          onError: (err) => {
            toast({
              title: "Enrolled, but settings did not save",
              description: err.message,
              variant: "destructive",
            });
          },
        },
      );
    } else {
      toast({
        title: "Voice enrolled — Server voice is on",
        description: `${clipCount} phrases processed. Save Configuration if prompted.`,
      });
    }
  }

  if (isLoading) return <DashboardLayout><div className="animate-spin w-8 h-8 border-2 border-primary rounded-full mx-auto mt-20"></div></DashboardLayout>;

  return (
    <DashboardLayout>
      <div className="max-w-3xl mx-auto">
        <div className="mb-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <h1 className="text-3xl font-display font-bold text-foreground">Configuration</h1>
              <p className="type-body mt-2 max-w-prose text-muted-foreground">
                Set up how the tablet looks, sounds and helps {activeChild?.name ?? "your child"}.
              </p>
            </div>
            <label className="flex flex-col gap-2 type-label text-muted-foreground min-w-56">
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

        <Stack as="form" space="section" onSubmit={handleSubmit}>
          {/* Profile Card */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <UserCircle className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="type-section-title">Basic Information</h2>
            </div>
            <div className="p-6">
              <label className="block type-label mb-2">Child's Name</label>
              <input 
                type="text" 
                value={formData.name}
                onChange={e => setFormData({...formData, name: e.target.value})}
                className="w-full px-4 py-3 rounded-xl border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                required
              />
            </div>
          </div>

          {/* Parental Controls Card */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <Lock className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="type-section-title">Parental Controls</h2>
            </div>
            <div className="p-6 space-y-6">
              {/* PIN — per caregiver account, protects exiting any child's tablet */}
              <div className="space-y-3">
                <div>
                  <p className="type-label">Caregiver PIN</p>
                  <p className="type-support mt-1">
                    {parentalControls?.pinIsSet ? "A PIN is set on your account." : "No PIN set yet."}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="password"
                    inputMode="numeric"
                    placeholder="New PIN (4-6 digits)"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="px-4 py-2.5 rounded-xl border bg-background text-foreground"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    placeholder="Confirm PIN"
                    value={pinConfirmInput}
                    onChange={(e) => setPinConfirmInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="px-4 py-2.5 rounded-xl border bg-background text-foreground"
                  />
                </div>
                {pinError && <p className="type-support text-destructive">{pinError}</p>}
                <button
                  type="button"
                  onClick={handleSetPin}
                  disabled={settingPin || !pinInput}
                  className="px-4 py-2 rounded-xl border font-medium text-sm hover:bg-muted disabled:opacity-50"
                >
                  {settingPin ? "Saving…" : parentalControls?.pinIsSet ? "Change PIN" : "Set PIN"}
                </button>

                <label className="flex items-center gap-3 pt-2">
                  <input
                    type="checkbox"
                    checked={parentalControls?.pinLockEnabled ?? false}
                    disabled={!parentalControls?.pinIsSet || updatingParentalSettings}
                    onChange={(e) => handleTogglePinLockEnabled(e.target.checked)}
                    className="w-5 h-5 rounded"
                  />
                  <span className="type-body">
                    Require this PIN to leave the child tablet
                    {!parentalControls?.pinIsSet && " (set a PIN first)"}
                  </span>
                </label>
              </div>

              {/* Screen time — per child, saved with the rest of this form */}
              <div className="space-y-3 border-t pt-6">
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={formData.screenTimeSettings.enabled}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        screenTimeSettings: { ...formData.screenTimeSettings, enabled: e.target.checked },
                      })
                    }
                    className="w-5 h-5 rounded"
                  />
                  <span className="type-label">Limit screen time for {formData.name || "this child"}</span>
                </label>
                {/* V1-1: tells the caregiver what a limit actually does. A limit locks Playtime;
                    Talk is never locked. Minutes on Talk still count towards the limit (decision
                    D-1), but the child can always communicate. */}
                <p className="pl-8 type-support">
                  Talk always stays available, even when a limit is reached.
                </p>

                {formData.screenTimeSettings.enabled && (
                  <div className="pl-8 space-y-4">
                    <div>
                      <label className="block type-label mb-2">Daily limit (minutes)</label>
                      <input
                        type="number"
                        min={0}
                        max={1440}
                        value={formData.screenTimeSettings.dailyLimitMinutes ?? ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            screenTimeSettings: {
                              ...formData.screenTimeSettings,
                              dailyLimitMinutes: e.target.value === "" ? null : Number(e.target.value),
                            },
                          })
                        }
                        placeholder="No limit"
                        className="w-40 px-4 py-2.5 rounded-xl border bg-background text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block type-label mb-2">Allowed times</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          value={formData.screenTimeSettings.windowStart ?? ""}
                          onChange={(e) => {
                            const start = e.target.value;
                            setFormData({
                              ...formData,
                              screenTimeSettings: {
                                ...formData.screenTimeSettings,
                                windowStart: isValidHHMM(start) ? start : null,
                              },
                            });
                          }}
                          className="px-3 py-2 rounded-xl border bg-background text-foreground"
                        />
                        <span className="type-support">to</span>
                        <input
                          type="time"
                          value={formData.screenTimeSettings.windowEnd ?? ""}
                          onChange={(e) => {
                            const end = e.target.value;
                            setFormData({
                              ...formData,
                              screenTimeSettings: {
                                ...formData.screenTimeSettings,
                                windowEnd: isValidHHMM(end) ? end : null,
                              },
                            });
                          }}
                          className="px-3 py-2 rounded-xl border bg-background text-foreground"
                        />
                      </div>
                      <p className="type-support mt-2">
                        When your child can use the tablet. Leave both empty to allow any time of day.
                      </p>
                      <p className="type-support mt-1 font-medium text-foreground" data-testid="allowed-window-preview">
                        {describeAllowedWindow(
                          formData.screenTimeSettings.windowStart,
                          formData.screenTimeSettings.windowEnd,
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3.10: Playtime is off in V1; its settings are not offered when the flag is off. */}
          {isLearnAndPlayUiEnabled() && <PlaytimeSettingsCard childId={activeChildId} childName={formData.name} />}

          {/* Experience Card */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <SlidersHorizontal className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="type-section-title">Tablet Experience</h2>
            </div>
            
            <div className="p-6 space-y-6">
              <div>
                <label className="block type-label mb-3">Visual Theme</label>
                <div className="grid grid-cols-2 gap-4">
                  <label className={`
                    border-2 rounded-xl p-4 cursor-pointer transition-all
                    ${formData.theme === 'playful' ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}
                  `}>
                    <input type="radio" name="theme" value="playful" className="sr-only" 
                      checked={formData.theme === 'playful'} onChange={() => setFormData({...formData, theme: 'playful'})} 
                    />
                    <div className="font-semibold text-primary mb-1">Playful</div>
                    <div className="type-support">Bright colors and strong contrast.</div>
                  </label>
                  
                  <label className={`
                    border-2 rounded-xl p-4 cursor-pointer transition-all
                    ${formData.theme === 'calm' ? 'border-teal-500 bg-teal-50/60' : 'border-border hover:border-teal-400/50'}
                  `}>
                    <input type="radio" name="theme" value="calm" className="sr-only"
                      checked={formData.theme === 'calm'} onChange={() => setFormData({...formData, theme: 'calm'})}
                    />
                    <div className="font-semibold text-teal-700 mb-1">Calm</div>
                    <div className="type-support">Soft colors and less going on at once.</div>
                  </label>
                </div>
              </div>

              <div>
                <label className="block type-label mb-3">Learning Complexity</label>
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
                <div className="mt-2 flex items-center justify-between type-support">
                  <span>Level 1: foundational</span>
                  <span className="font-semibold text-foreground">
                    Level {formData.complexityLevel}
                  </span>
                  <span>Level 3: advanced</span>
                </div>
                <p className="mt-3 type-support max-w-prose">{COMPLEXITY_COUPLING_DISCLOSURE}</p>
              </div>

              <div className="rounded-xl border border-border/70 bg-muted/20 p-4">
                <h3 className="type-section-title">Learning supports</h3>
                <p className="type-support mt-1 max-w-prose">How the tablet gives hints during lessons. The defaults suit most children.</p>
                <ShowMore className="mt-3" moreLabel="Adjust hint settings" lessLabel="Hide hint settings">
                <Stack space="block">
                <label className="block type-label">
                  Wait before giving a hint (milliseconds)
                  <input
                    type="number"
                    min={0}
                    max={60000}
                    className="mt-1 w-full rounded-lg border px-3 py-2"
                    value={formData.instructionalSupport.waitTimeMsBeforePrompt}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalSupport: {
                          ...formData.instructionalSupport,
                          waitTimeMsBeforePrompt: Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
                <label className="block type-label">
                  Most hints for one question
                  <input
                    type="number"
                    min={0}
                    max={8}
                    className="mt-1 w-full rounded-lg border px-3 py-2"
                    value={formData.instructionalSupport.maxPromptsPerItem}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalSupport: {
                          ...formData.instructionalSupport,
                          maxPromptsPerItem: Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-2 type-body">
                  <input
                    type="checkbox"
                    checked={formData.instructionalSupport.workedExamplesAllowed}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalSupport: {
                          ...formData.instructionalSupport,
                          workedExamplesAllowed: e.target.checked,
                        },
                      })
                    }
                  />
                  Allow worked examples
                </label>
                <label className="block type-label">
                  Fade hints down to
                  <select
                    className="mt-1 w-full rounded-lg border px-3 py-2"
                    value={formData.instructionalSupport.promptFadeTarget}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalSupport: {
                          ...formData.instructionalSupport,
                          promptFadeTarget: e.target.value as "independent" | "gesture" | "partial",
                        },
                      })
                    }
                  >
                    <option value="independent">No hint (on their own)</option>
                    <option value="gesture">A gesture</option>
                    <option value="partial">Partial help</option>
                  </select>
                </label>
                <label className="block type-label">
                  Kinds of hints to use (separate with commas)
                  <input
                    className="mt-1 w-full rounded-lg border px-3 py-2"
                    value={formData.instructionalSupport.promptModalities.join(", ")}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalSupport: {
                          ...formData.instructionalSupport,
                          promptModalities: e.target.value
                            .split(",")
                            .map((item) => item.trim())
                            .filter(Boolean) as typeof formData.instructionalSupport.promptModalities,
                        },
                      })
                    }
                  />
                </label>
                <label className="block type-label">
                  Hints to avoid (separate with commas)
                  <input
                    className="mt-1 w-full rounded-lg border px-3 py-2"
                    value={formData.instructionalSupport.promptsToAvoid.join(", ")}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalSupport: {
                          ...formData.instructionalSupport,
                          promptsToAvoid: e.target.value
                            .split(",")
                            .map((item) => item.trim())
                            .filter(Boolean),
                        },
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-2 type-body">
                  <input
                    type="checkbox"
                    checked={formData.instructionalPilotOptIn}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        instructionalPilotOptIn: e.target.checked,
                      })
                    }
                  />
                  Join the pilot that lets lessons switch the screen layout on their own (off unless you tick this)
                </label>
                </Stack>
                </ShowMore>
              </div>

              <div>
                <label className="block type-label mb-3">Interface Complexity</label>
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
                <label className="block type-label mb-3">Feedback Preferences</label>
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
                        <div className="type-support mt-1">{item.description}</div>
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
              <h2 className="type-section-title">Child tablet — communication boards</h2>
            </div>
            <div className="p-6 space-y-6">
              <div className="rounded-xl border border-border bg-background p-4 space-y-4">
                <div>
                  <h3 className="font-medium text-foreground">Communication board packs</h3>
                  <p className="type-support mt-1 max-w-prose">
                    Choose which boards show on your child&apos;s tablet. They&apos;re grouped by how often your child may need them.
                  </p>
                </div>
                {(["daily", "sometimes", "rare"] as AacFrequencyTier[]).map((tier) => (
                  <div key={tier} className="space-y-2">
                    <p className="type-detail font-semibold uppercase tracking-wide">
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
                              <span className="block type-detail capitalize">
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

              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-4">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <Volume2 className="w-5 h-5 text-primary" />
                  Voice enrollment & TTS
                </div>
                <p className="type-support max-w-prose">
                  Record a few short phrases so the Speak button can sound like a familiar voice. Recording switches the Speak button to the <strong>Server</strong> voice. Choose <strong>Browser only</strong> to use the device&apos;s built-in voice instead.
                </p>
                <div
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${voiceStatusTone}`}
                  role="status"
                >
                  {voiceStatusLabel === "Service starting or unavailable" || voiceStatusLabel === "Service not configured" ? (
                    <AlertCircle className="w-3.5 h-3.5" />
                  ) : enrolled ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : null}
                  {voiceStatusLabel}
                  {voiceHealth?.reachable && voiceHealth.device === "mps" ? (
                    <span className="font-normal opacity-80">(Apple GPU / Metal)</span>
                  ) : null}
                  {voiceHealth?.reachable && voiceHealth.device === "cuda" ? (
                    <span className="font-normal opacity-80">(NVIDIA CUDA)</span>
                  ) : null}
                  {voiceHealth?.reachable && voiceHealth.device === "cpu" ? (
                    <span className="font-normal opacity-80">(CPU — slower)</span>
                  ) : null}
                </div>
                {voiceHealth?.message && !voiceHealth.reachable ? (
                  <p className="type-support text-amber-800 dark:text-amber-200">{voiceHealth.message}</p>
                ) : null}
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
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 type-support text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
                  Record only a voice you have the right to use for this child. You can remove the enrollment at any time. Not for impersonation, clinical claims, or emergencies.
                </div>

                {/* Speak button output */}
                <div>
                  <label className="block type-label mb-2">Speak button output</label>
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
                    <option value="off">Browser only — device Web Speech (always available)</option>
                    <option value="browser">Browser — Web Speech API</option>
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
                      <label className="block type-label mb-2">Default speaking tone</label>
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
                        disabled={!profile?.communicationBoard?.voice?.caregiverConsentAt || isPending || !voiceReady}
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
                      disabled={!profile?.communicationBoard?.voice?.caregiverConsentAt || isPending || !voiceReady}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 hover:opacity-90"
                    >
                      <Wand2 className="w-4 h-4" />
                      Start voice enrollment wizard
                    </button>
                    <p className="type-detail">8 guided phrases · 2–3 minutes</p>
                    {!voiceReady ? (
                      <p className="w-full type-support text-amber-800 dark:text-amber-200">
                        You can record once the voice service is ready. This page checks again on its own.
                      </p>
                    ) : null}
                  </div>
                )}

                {profile?.id != null ? (
                  <PronunciationOverridesPanel childId={profile.id} />
                ) : null}
              </div>
            </div>
          </div>

          {/* Skill check results */}
          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <FileCheck className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="type-section-title">Skill check results</h2>
            </div>
            <div className="p-6 space-y-6">
              <p className="type-support max-w-prose">
                These come from your answers in the skill check. You can adjust them here. The tablet uses the recommended level for lessons and games.
              </p>

              {assessmentLoading ? (
                <div className="py-4 text-center type-support">Loading assessment…</div>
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
                    <label className="block type-label mb-3">Domain scores (1 = limited, 3 = strong)</label>
                    <div className="grid grid-cols-2 gap-4">
                      {ASSESSMENT_DOMAIN_KEYS.map((key) => (
                        <div key={key} className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3">
                          <span className="text-sm font-medium">{DOMAIN_LABELS[key]}</span>
                          <select
                            value={assessmentForm.domainScores[key] ?? ""}
                            onChange={(e) =>
                              setAssessmentForm((prev) => ({
                                ...prev,
                                domainScores: {
                                  ...prev.domainScores,
                                  // "" = not scored (skill check v2 saves too-few-answer areas as null).
                                  [key]: e.target.value === "" ? null : (Number(e.target.value) as 1 | 2 | 3),
                                },
                              }))
                            }
                            className="rounded-lg border border-input bg-background px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20"
                          >
                            <option value="">Not scored</option>
                            <option value={1}>1</option>
                            <option value={2}>2</option>
                            <option value={3}>3</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block type-label mb-2">Support level</label>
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
                          {supportLevelLabel(n)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block type-label mb-2">Recommended tablet complexity</label>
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
                    {/* Package 5 (F-06): the recommendation is not the applied setting; status below says which. */}
                    <p className="mt-1 type-support">Level {assessmentForm.recommendedComplexity}</p>
                  </div>
                  {latestAssessment ? (
                    <AppliedSetting
                      recommended={latestAssessment.recommendedComplexity}
                      applied={profile?.complexityLevel}
                      applying={applyingComplexity && isPending}
                      onApply={() => {
                        if (profile?.id == null) return;
                        setApplyingComplexity(true);
                        updateProfile(
                          { complexityLevel: latestAssessment.recommendedComplexity, childId: profile.id },
                          {
                            onError: (e) => toast({ title: "Could not apply", description: e.message, variant: "destructive" }),
                            onSettled: () => setApplyingComplexity(false),
                          },
                        );
                      }}
                    />
                  ) : null}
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
              <div className="w-9 h-9 rounded-lg bg-sky-500/10 flex items-center justify-center">
                <UserCircle className="text-sky-600 w-5 h-5" strokeWidth={1.8} />
              </div>
              <div>
                <h2 className="type-section-title">Learner profile</h2>
                <p className="type-support">Helps AuXel suggest activities and notice patterns for your child.</p>
              </div>
            </div>
            <div className="p-6">
              {activeChildId != null ? (
                <LearnerProfilePanel childId={activeChildId} />
              ) : (
                <p className="type-support">Choose a child above to edit their learner profile.</p>
              )}
            </div>
          </div>

          <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
            <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                <BrainCircuit className="text-primary w-5 h-5" strokeWidth={1.8} />
              </div>
              <h2 className="type-section-title">Adaptive engine baseline</h2>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <p className="type-support max-w-prose">
                  The tablet starts from your settings above: theme, sensory preferences, interface and skill check.
                </p>
                <ShowMore className="mt-2" moreLabel="What happens when I save?" lessLabel="Hide">
                  <p className="type-support max-w-prose">
                    When you save, the tablet updates right away. It keeps what it noticed during the session in
                    progress, such as signs your child needs a break.
                  </p>
                </ShowMore>
              </div>

              {!adaptiveState ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 type-support">
                  Save a profile and a skill check to see how the tablet will adapt.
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
                    <div className="type-label">What the tablet is doing now</div>
                    <div className="mt-3 grid gap-3 type-support md:grid-cols-2">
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
                        Session load:{" "}
                        <span className="text-foreground">
                          {adaptiveState.uiContract.metrics.sessionLoadScore.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/20 px-4 py-3">
                    <p className="type-support max-w-prose">
                      This shows your saved settings. To see why the tablet chose each one, open the full explanation.
                    </p>
                    <Link href="/dashboard/adaptive">
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                      >
                        See why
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
        </Stack>
      </div>
      {showEnrollWizard && profile && (
        <VoiceEnrollmentWizard
          childId={profile.id}
          caregiverConsentAt={formData.communicationBoard.voice?.caregiverConsentAt}
          alreadyEnrolled={formData.communicationBoard.voice?.enrollmentStatus === "uploaded"}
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
      <div className="type-detail font-semibold uppercase tracking-wide">{label}</div>
      <div className="mt-2 text-base font-semibold text-foreground">{value}</div>
    </div>
  );
}

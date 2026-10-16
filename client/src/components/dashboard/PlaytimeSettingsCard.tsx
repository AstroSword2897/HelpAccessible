import { useEffect, useState } from "react";
import { Gamepad2 } from "lucide-react";
import { usePlaytimeSettings, useUpdatePlaytimeSettings } from "@/hooks/use-playtime-settings";
import { useResetWorld } from "@/hooks/learn-and-play/useWorldState";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import {
  CUSTOMIZATION_OPTIONS,
  CUSTOMIZATION_OPTION_IDS,
} from "@shared/learn-and-play/worldCustomization";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DOMAIN_IDS,
  DOMAINS,
  SUBDOMAINS,
  domainForSubdomain,
  subdomainsForDomain,
  type DomainId,
  type SubdomainId,
} from "@shared/learn-and-play/taxonomy";
import { LAP_THEME_IDS, themeLabel, type LapThemeId } from "@shared/learn-and-play/themeRegistry";
import {
  ALL_COMMUNICATION_MODALITIES,
  AAC_ALWAYS_AVAILABLE_MODALITY,
  type SensoryIntensity,
} from "@shared/learn-and-play/playtimeSettings";
import type { CommunicationModality } from "@shared/learn-and-play/play-comm/types";

const MODALITY_LABELS: Record<CommunicationModality, string> = {
  spoken: "Spoken",
  aac_symbol: "AAC symbols (always available)",
  typed: "Typed text",
  photo: "Photo",
  gesture: "Gesture",
  manual_sign: "Manual sign",
  object: "Object",
  partner_assisted: "Partner-assisted",
  precomposed_phrase: "Pre-composed phrase",
};

const SENSORY_INTENSITY_OPTIONS: { value: SensoryIntensity; label: string }[] = [
  { value: "calm", label: "Calm — minimal stimulation" },
  { value: "standard", label: "Standard" },
  { value: "high", label: "High — more energetic presentation" },
];

type EditableState = {
  playtimeEnabled: boolean;
  allowedWorldIds: LapThemeId[];
  allowedDomainIds: DomainId[];
  sessionDurationMinutes: number | null;
  sensoryIntensity: SensoryIntensity;
  reducedMotion: boolean;
  soundEnabled: boolean;
  allowedCommunicationModalities: CommunicationModality[];
  requiredSubdomainIds: SubdomainId[];
  customizationEnabled: boolean;
  allowedCustomizationIds: string[];
};

function toggleInArray<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** Server contract: null = all allowed. The form edits a concrete list, so expand null for display. */
function expandAllowed<T extends string>(list: readonly string[] | null, all: readonly T[]): T[] {
  return list === null ? [...all] : (list.filter((id) => (all as readonly string[]).includes(id)) as T[]);
}

/** Shows the server's own message for a rejected save (errors arrive as { error: { message } }). */
function saveErrorMessage(error: unknown): string {
  const body = (error as { body?: { error?: { message?: unknown } } } | null)?.body;
  const serverMessage = body?.error?.message;
  if (typeof serverMessage === "string" && serverMessage) return serverMessage;
  return "Couldn't save Playtime settings. Please try again.";
}

/** Every option ticked is saved as null, so worlds/activities added later are allowed too. */
function collapseAllowed<T extends string>(list: T[], all: readonly T[]): T[] | null {
  return all.every((id) => list.includes(id)) ? null : list;
}

export function PlaytimeSettingsCard({ childId, childName }: { childId: number | null; childName: string }) {
  const { data: settings } = usePlaytimeSettings(childId);
  const { mutate: updateSettings, isPending, error: saveError } = useUpdatePlaytimeSettings(childId);
  const { mutate: resetWorld, isPending: isResetting, error: resetError } = useResetWorld(childId);
  const [form, setForm] = useState<EditableState | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  // World controls (AU-PLAY-05) only when the Learn & Play UI is released; the API is closed otherwise.
  const worldControlsEnabled = isLearnAndPlayUiEnabled();

  useEffect(() => {
    if (!settings) return;
    setForm({
      playtimeEnabled: settings.playtimeEnabled,
      allowedWorldIds: expandAllowed<LapThemeId>(settings.allowedWorldIds, LAP_THEME_IDS),
      allowedDomainIds: expandAllowed<DomainId>(settings.allowedDomainIds, DOMAIN_IDS),
      sessionDurationMinutes: settings.sessionDurationMinutes,
      sensoryIntensity: settings.sensoryIntensity,
      reducedMotion: settings.reducedMotion,
      soundEnabled: settings.soundEnabled,
      allowedCommunicationModalities: settings.allowedCommunicationModalities as CommunicationModality[],
      // A required activity can only be done in an allowed activity type; drop any that aren't
      // (e.g. an older row), so a save never sends a combination the server rejects.
      customizationEnabled: settings.customizationEnabled,
      allowedCustomizationIds: expandAllowed<string>(
        settings.allowedCustomizationIds,
        CUSTOMIZATION_OPTION_IDS,
      ),
      requiredSubdomainIds: (settings.requiredSubdomainIds as SubdomainId[]).filter((id) =>
        expandAllowed<DomainId>(settings.allowedDomainIds, DOMAIN_IDS).includes(domainForSubdomain(id)),
      ),
    });
  }, [settings]);

  if (!form) return null;

  const save = () => {
    updateSettings({
      ...form,
      allowedWorldIds: collapseAllowed(form.allowedWorldIds, LAP_THEME_IDS),
      allowedDomainIds: collapseAllowed(form.allowedDomainIds, DOMAIN_IDS),
      allowedCustomizationIds: collapseAllowed(form.allowedCustomizationIds, CUSTOMIZATION_OPTION_IDS),
    });
  };

  // An empty list means "nothing allowed" (Playtime shows nothing; Talk is unaffected), so ask first.
  const handleSave = () => {
    if (form.allowedWorldIds.length === 0 || form.allowedDomainIds.length === 0) {
      setConfirmEmpty(true);
      return;
    }
    save();
  };

  return (
    <div className="bg-card border rounded-2xl shadow-sm overflow-hidden ring-1 ring-border/50">
      <div className="px-6 py-4 border-b bg-muted/30 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
          <Gamepad2 className="text-primary w-5 h-5" strokeWidth={1.8} />
        </div>
        <h2 className="font-semibold text-lg">Playtime</h2>
      </div>
      <div className="p-6 space-y-6">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={form.playtimeEnabled}
            onChange={(e) => setForm({ ...form, playtimeEnabled: e.target.checked })}
            className="w-5 h-5 rounded"
          />
          <span className="text-sm font-medium">Enable Playtime for {childName || "this child"}</span>
        </label>

        <div>
          <p className="text-sm font-medium mb-2">Available worlds</p>
          <div className="flex flex-wrap gap-4">
            {LAP_THEME_IDS.map((worldId) => (
              <label key={worldId} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.allowedWorldIds.includes(worldId)}
                  onChange={() =>
                    setForm({ ...form, allowedWorldIds: toggleInArray(form.allowedWorldIds, worldId) })
                  }
                  className="w-5 h-5 rounded"
                />
                <span className="text-sm">{themeLabel(worldId)}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-medium mb-2">Available activity categories</p>
          <div className="grid grid-cols-2 gap-2">
            {DOMAIN_IDS.map((domainId) => (
              <label key={domainId} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.allowedDomainIds.includes(domainId)}
                  onChange={() => {
                    const turningOff = form.allowedDomainIds.includes(domainId);
                    setForm({
                      ...form,
                      allowedDomainIds: toggleInArray(form.allowedDomainIds, domainId),
                      // Turning a category off also drops its required activities.
                      requiredSubdomainIds: turningOff
                        ? form.requiredSubdomainIds.filter((id) => domainForSubdomain(id) !== domainId)
                        : form.requiredSubdomainIds,
                    });
                  }}
                  className="w-5 h-5 rounded"
                />
                <span className="text-sm">{DOMAINS[domainId].label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">Session duration (minutes)</label>
          <input
            type="number"
            min={1}
            max={240}
            value={form.sessionDurationMinutes ?? ""}
            onChange={(e) =>
              setForm({
                ...form,
                sessionDurationMinutes: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            placeholder="No limit"
            className="w-40 px-4 py-2.5 rounded-xl border bg-background text-foreground"
          />
        </div>

        <div>
          <p className="text-sm font-medium mb-2">Sensory presentation</p>
          <div className="flex flex-col gap-2">
            {SENSORY_INTENSITY_OPTIONS.map((opt) => (
              <label key={opt.value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="sensoryIntensity"
                  checked={form.sensoryIntensity === opt.value}
                  onChange={() => setForm({ ...form, sensoryIntensity: opt.value })}
                  className="w-5 h-5"
                />
                <span className="text-sm">{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={form.reducedMotion}
            onChange={(e) => setForm({ ...form, reducedMotion: e.target.checked })}
            className="w-5 h-5 rounded"
          />
          <span className="text-sm">Reduce motion/animation during Playtime</span>
        </label>

        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={form.soundEnabled}
            onChange={(e) => setForm({ ...form, soundEnabled: e.target.checked })}
            className="w-5 h-5 rounded"
          />
          <span className="text-sm">Sound during Playtime</span>
        </label>

        <div>
          <p className="text-sm font-medium mb-2">Communication modes allowed during Playtime</p>
          <div className="grid grid-cols-2 gap-2">
            {ALL_COMMUNICATION_MODALITIES.map((modality) => {
              const isAac = modality === AAC_ALWAYS_AVAILABLE_MODALITY;
              return (
                <label key={modality} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isAac || form.allowedCommunicationModalities.includes(modality)}
                    disabled={isAac}
                    onChange={() =>
                      setForm({
                        ...form,
                        allowedCommunicationModalities: toggleInArray(
                          form.allowedCommunicationModalities,
                          modality,
                        ),
                      })
                    }
                    className="w-5 h-5 rounded"
                  />
                  <span className="text-sm">{MODALITY_LABELS[modality]}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-sm font-medium mb-2">Required activities</p>
          <div className="space-y-3">
            {DOMAIN_IDS.filter((domainId) => form.allowedDomainIds.includes(domainId)).map((domainId) => (
              <div key={domainId}>
                <p className="text-xs font-medium text-muted-foreground mb-1">{DOMAINS[domainId].label}</p>
                <div className="grid grid-cols-2 gap-2 pl-2">
                  {subdomainsForDomain(domainId).map((subdomainId) => (
                    <label key={subdomainId} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.requiredSubdomainIds.includes(subdomainId)}
                        onChange={() =>
                          setForm({
                            ...form,
                            requiredSubdomainIds: toggleInArray(form.requiredSubdomainIds, subdomainId),
                          })
                        }
                        className="w-5 h-5 rounded"
                      />
                      <span className="text-sm">{SUBDOMAINS[subdomainId].label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {worldControlsEnabled ? (
          <div className="space-y-3 border-t pt-5">
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                data-testid="customization-enabled"
                checked={form.customizationEnabled}
                onChange={(e) => setForm({ ...form, customizationEnabled: e.target.checked })}
                className="w-5 h-5 rounded"
              />
              <span className="text-sm">Let {childName} decorate their world</span>
            </label>
            <p className="text-xs text-muted-foreground">
              Off by default. When on, {childName} can pick from the set colours you allow below.
              These are decorations only — they never change activities or difficulty.
            </p>
            {form.customizationEnabled ? (
              <div className="grid grid-cols-2 gap-2">
                {CUSTOMIZATION_OPTIONS.map((option) => (
                  <label key={option.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      data-testid={`customization-option-${option.id}`}
                      checked={form.allowedCustomizationIds.includes(option.id)}
                      onChange={() =>
                        setForm({
                          ...form,
                          allowedCustomizationIds: toggleInArray(form.allowedCustomizationIds, option.id),
                        })
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span className="text-sm">{option.label}</span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <button
          type="button"
          onClick={handleSave}
          disabled={isPending}
          className="px-4 py-2 rounded-xl border font-medium text-sm hover:bg-muted disabled:opacity-50"
        >
          {isPending ? "Saving…" : "Save Playtime settings"}
        </button>
        {saveError ? (
          <p role="alert" className="text-sm text-destructive">
            {saveErrorMessage(saveError)}
          </p>
        ) : null}

        {worldControlsEnabled ? (
          <div className="border-t pt-5 space-y-2">
            <p className="text-sm font-medium">Start {childName}&apos;s world over</p>
            <p className="text-xs text-muted-foreground">
              Clears what {childName} has collected, built and decorated. Their activity history,
              stars and progress records are not affected.
            </p>
            <button
              type="button"
              data-testid="reset-world"
              onClick={() => setConfirmReset(true)}
              disabled={isResetting}
              className="px-4 py-2 rounded-xl border border-destructive/40 text-destructive font-medium text-sm hover:bg-destructive/10 disabled:opacity-50"
            >
              {isResetting ? "Resetting…" : "Reset world"}
            </button>
            {resetError ? (
              <p role="alert" className="text-sm text-destructive">
                {saveErrorMessage(resetError)}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start {childName}&apos;s world over?</AlertDialogTitle>
            <AlertDialogDescription>
              Everything {childName} has collected, built and decorated will be removed, and this
              cannot be undone. Their activity history, stars and progress records stay exactly as
              they are.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep their world</AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-reset-world"
              onClick={() => {
                setConfirmReset(false);
                resetWorld();
              }}
            >
              Reset world
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmEmpty} onOpenChange={setConfirmEmpty}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn off every {form.allowedWorldIds.length === 0 ? "world" : "activity type"}?</AlertDialogTitle>
            <AlertDialogDescription>
              {childName || "Your child"} won't be able to play any Playtime games until you turn one back on.
              Talk stays available.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmEmpty(false);
                save();
              }}
            >
              Save anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

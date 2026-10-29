import type {
  InsertChildProfile,
  InsertSessionLog,
  InsertAdaptiveAuditEventRow,
  InsertAdaptiveStateSnapshotRow,
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  InsertEmailDelivery,
  InsertEmailDeliveryEvent,
  InsertEmailInboxMessage,
  InsertMailAttachment,
  InsertMailMessage,
  InsertMailProviderConnection,
  InsertMailSyncCursor,
  InsertMailbox,
  InsertPrompt,
  InsertSkillAssessment,
  InsertUser,
  InsertSession,
  ChildProfile,
  SessionLog,
  VoiceSystemEvent,
  VoiceUsageEvent,
  EmailDelivery,
  EmailDeliveryEvent,
  EmailInboxMessage,
  MailAttachment,
  MailMessage,
  MailProviderConnection,
  MailSyncCursor,
  Mailbox,
  Prompt,
  SkillAssessment,
  CarePlanItem,
  InsertCarePlanItem,
  InterventionCompletion,
  InsertOutcomeSnapshot,
  OutcomeSnapshot,
  TabletEvent,
  InsertTabletEvent,
  BehaviorEvent,
  InsertBehaviorEvent,
  InsertCrisisEvent,
  InsertCrisisSignalSnapshot,
  CrisisEvent,
  CrisisSignalSnapshot,
  CrisisTriggerType,
  CrisisSuppressionRule,
  TherapistInvite,
  TherapistChildLink,
  User,
  Session,
  UpdateChildProfileRequest,
  OutboxEvent,
  InsertOutboxEvent,
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
  CommunicationBoardSettings,
} from "@shared/schema";
import { DEFAULT_CHILD_THEME } from "@shared/schema";
import { DEFAULT_INSTRUCTIONAL_SUPPORT, type InstructionalSupport } from "@shared/instructional-safety/instructionalSupport";
import { normalizeScreenTimeSettings } from "@shared/parentalControls";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import { hashToken } from "../../security/token";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { IStorage } from "../types";
import { outboxClaimLeaseMs, summarizeVoiceUsageEvents, summarizeVoiceSystemEvents } from "../helpers";
import type { MemoryStorage } from "../MemoryStorage";

// Domain: children (MemoryStorage)
export async function getChildProfile(store: MemoryStorage, id: number): Promise<ChildProfile | undefined> {
  return store.childProfiles.get(id);
}

export async function updateChildProfile(store: MemoryStorage, 
  id: number,
  updates: UpdateChildProfileRequest,
): Promise<ChildProfile | undefined> {
  const existing = store.childProfiles.get(id);
  if (!existing) {
    return undefined;
  }

  const updated: ChildProfile = {
    ...existing,
    ...updates,
    sensoryPreferences:
      updates.sensoryPreferences ?? existing.sensoryPreferences ?? null,
    communicationBoard: (updates.communicationBoard !== undefined
      ? updates.communicationBoard
      : (existing.communicationBoard ?? { icons: {} })) as CommunicationBoardSettings,
    instructionalSupport: (updates.instructionalSupport ??
      existing.instructionalSupport ??
      DEFAULT_INSTRUCTIONAL_SUPPORT) as InstructionalSupport,
    screenTimeSettings: normalizeScreenTimeSettings(
      updates.screenTimeSettings !== undefined ? updates.screenTimeSettings : existing.screenTimeSettings,
    ),
  };

  store.childProfiles.set(id, updated);
  return updated;
}

export async function createChildProfile(store: MemoryStorage, profile: InsertChildProfile): Promise<ChildProfile> {
  const newProfile: ChildProfile = {
    id: store.nextChildProfileId++,
    userId: profile.userId ?? null,
    name: profile.name,
    avatar: profile.avatar ?? "default-avatar.png",
    theme: profile.theme ?? DEFAULT_CHILD_THEME,
    complexityLevel: profile.complexityLevel ?? 1,
    interfaceType: profile.interfaceType ?? "hybrid",
    sensoryPreferences:
      profile.sensoryPreferences ?? {
        sound: true,
        vibration: true,
        visualFeedback: true,
      },
    communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
    instructionalSupport: (profile.instructionalSupport as InstructionalSupport | undefined) ?? DEFAULT_INSTRUCTIONAL_SUPPORT,
    instructionalPilotOptIn: profile.instructionalPilotOptIn ?? false,
    screenTimeSettings: normalizeScreenTimeSettings(profile.screenTimeSettings),
    playtimeEnabled: profile.playtimeEnabled ?? true,
    dateOfBirth: profile.dateOfBirth ?? null,
    behaviorDataRevision: 0,
    setupAcknowledgedAt: null,
  };
  store.childProfiles.set(newProfile.id, newProfile);
  return newProfile;
}

export async function getChildProfilesByUserId(store: MemoryStorage, userId: number): Promise<ChildProfile[]> {
  return Array.from(store.childProfiles.values()).filter((c) => c.userId === userId);
}


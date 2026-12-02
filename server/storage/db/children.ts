import {
  childProfiles,
  type InsertChildProfile,
  type ChildProfile,
  type UpdateChildProfileRequest,
  type CommunicationBoardSettings,
} from "@shared/schema";
import { DEFAULT_INSTRUCTIONAL_SUPPORT, type InstructionalSupport } from "@shared/instructional-safety/instructionalSupport";
import { normalizeScreenTimeSettings } from "@shared/parentalControls";
import { eq } from "drizzle-orm";
import { requireDatabase } from "../helpers";
// Domain: children (DatabaseStorage)
export async function getChildProfile(id: number): Promise<ChildProfile | undefined> {
  const database = requireDatabase();
  const [profile] = await database
    .select()
    .from(childProfiles)
    .where(eq(childProfiles.id, id));
  return profile;
}

export async function updateChildProfile(id: number, updates: UpdateChildProfileRequest): Promise<ChildProfile | undefined> {
  const database = requireDatabase();
  /** drizzle-zod infers jsonb nested fields as `unknown`; column type is CommunicationBoardSettings */
  const [profile] = await database
    .update(childProfiles)
    .set(updates as Partial<ChildProfile>)
    .where(eq(childProfiles.id, id))
    .returning();
  return profile;
}

export async function createChildProfile(profile: InsertChildProfile): Promise<ChildProfile> {
  const database = requireDatabase();
  const [newProfile] = await database.insert(childProfiles).values({
    ...profile,
    userId: profile.userId ?? null,
    communicationBoard: (profile.communicationBoard ?? { icons: {} }) as CommunicationBoardSettings,
    instructionalSupport: (profile.instructionalSupport ?? DEFAULT_INSTRUCTIONAL_SUPPORT) as InstructionalSupport,
    screenTimeSettings: normalizeScreenTimeSettings(profile.screenTimeSettings),
  }).returning();
  return newProfile;
}

export async function getChildProfilesByUserId(userId: number): Promise<ChildProfile[]> {
  const database = requireDatabase();
  return await database.select().from(childProfiles).where(eq(childProfiles.userId, userId));
}


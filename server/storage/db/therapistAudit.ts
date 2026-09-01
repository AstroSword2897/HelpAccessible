import { db } from "../../db";
import { therapistAccessLog } from "@shared/schema";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function logTherapistAccess(entry: {
  therapistId: number;
  childId: number;
  route: string;
  method: string;
  requestId?: string;
}): Promise<void> {
  const database = requireDatabase();
  await database.insert(therapistAccessLog).values({
    therapistId: entry.therapistId,
    childId: entry.childId,
    route: entry.route,
    method: entry.method,
    requestId: entry.requestId ?? null,
  });
}

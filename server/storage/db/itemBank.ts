import { eq } from "drizzle-orm";
import { db } from "../../db";
import { itemBank } from "@shared/assessmentSchema";
import type { ItemBankRow } from "@shared/assessmentSchema";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

export async function listItemBank(domain?: string): Promise<ItemBankRow[]> {
  const database = requireDatabase();
  if (domain) {
    return database.select().from(itemBank).where(eq(itemBank.domain, domain));
  }
  return database.select().from(itemBank);
}

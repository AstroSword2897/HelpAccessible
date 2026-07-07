import { isDatabaseConfigured, checkDatabase } from "./db";
import { isMailgunConfigured } from "./mailgun";
import { getAppUrl } from "./appUrl";
import { log } from "./log";

export type DatabaseBootStatus = "connected" | "in-memory" | "failed";

export async function getDatabaseBootStatus(): Promise<DatabaseBootStatus> {
  if (!isDatabaseConfigured) return "in-memory";
  const ok = await checkDatabase();
  return ok ? "connected" : "failed";
}

export function describeMailgunStatus(): string {
  if (!process.env.EMAIL_FROM?.trim()) return "missing EMAIL_FROM";
  if (!isMailgunConfigured()) return "missing MAILGUN_API_KEY or MAILGUN_DOMAIN";
  return "configured";
}

export async function logStartupDiagnostics(): Promise<void> {
  const dbStatus = await getDatabaseBootStatus();
  const mailStatus = describeMailgunStatus();

  log(`Database: ${dbStatus}`);
  log(`Mailgun: ${mailStatus}`);
  log(`PUBLIC_APP_URL: ${getAppUrl()}`);
  log("Crisis crons: sweep 6h, email retry 5m");
}

/**
 * docs/MAIL_DELIVERABILITY.md §2: production must not send mail from a Mailgun sandbox domain or with links to a
 * local host. Development and test are unchanged. Messages name the setting, never its value.
 */
import { isIP } from "node:net";
import { isProductionEnv } from "@shared/service-auth/policy";

const MAILGUN_SANDBOX = /^sandbox[0-9a-f]+\.mailgun\.org$/i;
const LOCAL_NAME = /^(localhost|.+\.localhost|.+\.local)$/i;

/** 127.0.0.0/8 (loopback) and 0.0.0.0/8 (unspecified). */
function isLocalIPv4(ip: string): boolean {
  const first = Number(ip.split(".")[0]);
  return first === 127 || first === 0;
}

/** ::1, ::, and IPv4-mapped forms of a local IPv4 address (WHATWG URL writes ::ffff:127.0.0.1 as ::ffff:7f00:1). */
function isLocalIPv6(ip: string): boolean {
  if (ip === "::" || ip === "::1") return true;
  const mapped = /^::ffff:(.+)$/.exec(ip)?.[1];
  if (!mapped) return false;
  if (isIP(mapped) === 4) return isLocalIPv4(mapped);
  const hex = /^([0-9a-f]{1,4}):[0-9a-f]{1,4}$/.exec(mapped)?.[1];
  return hex !== undefined && isLocalIPv4(String(parseInt(hex, 16) >> 8));
}

/** docs/MAIL_DELIVERABILITY.md §2: a host no mail recipient can reach. */
function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (LOCAL_NAME.test(host)) return true;
  const version = isIP(host);
  if (version === 4) return isLocalIPv4(host);
  if (version === 6) return isLocalIPv6(host);
  return false;
}

/** The domain of the address in a From header such as `AuXel <noreply@mg.example.com>` or `noreply@mg.example.com`. */
function fromDomain(emailFrom: string): string | null {
  const address = /<([^>]+)>/.exec(emailFrom)?.[1] ?? emailFrom;
  const at = address.lastIndexOf("@");
  return at === -1 ? null : address.slice(at + 1).trim();
}

function publicHost(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Any transport passwordResetEmail.ts can send with. A server that cannot send mail has no links to protect. */
function mailTransportConfigured(env: NodeJS.ProcessEnv): boolean {
  const set = (k: string) => Boolean(env[k]?.trim());
  return (set("MAILGUN_API_KEY") && set("MAILGUN_DOMAIN")) || set("SMTP_URL") || set("SMTP_HOST") || set("RESEND_API_KEY");
}

export function mailDeliverabilityProblems(env: NodeJS.ProcessEnv): string[] {
  if (!isProductionEnv(env) || !mailTransportConfigured(env)) return [];
  const problems: string[] = [];
  if (MAILGUN_SANDBOX.test(env.MAILGUN_DOMAIN?.trim() ?? "")) {
    problems.push("MAILGUN_DOMAIN is a Mailgun sandbox domain; production needs a verified sending domain.");
  }
  const sender = fromDomain(env.EMAIL_FROM?.trim() ?? "");
  if (sender && MAILGUN_SANDBOX.test(sender)) {
    problems.push("EMAIL_FROM uses a Mailgun sandbox domain; production needs a verified sending domain.");
  }
  // The same order getAppUrl() (server/appUrl.ts) uses to build every link in mail.
  const linkBase = env.PUBLIC_APP_URL?.trim() || env.APP_URL?.trim() || "https://localhost";
  const host = publicHost(linkBase);
  if (host && isLocalHost(host)) {
    problems.push("PUBLIC_APP_URL (or APP_URL) points to a local host; every link and image in mail would point there.");
  }
  return problems;
}

/** Start-up check, next to the other assert…Policy calls in server/index.ts. */
export function assertMailDeliverabilityPolicy(env: NodeJS.ProcessEnv = process.env): void {
  const problems = mailDeliverabilityProblems(env);
  if (problems.length > 0) throw new Error(`Mail deliverability policy refused startup: ${problems.join(" ")}`);
}

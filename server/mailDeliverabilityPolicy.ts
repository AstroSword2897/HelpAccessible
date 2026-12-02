/**
 * docs/MAIL_DELIVERABILITY.md §2: production must not send mail from a Mailgun sandbox domain or with links to a
 * local host. Development and test are unchanged. Messages name the setting, never its value.
 */
import { isProductionEnv } from "@shared/service-auth/policy";

const MAILGUN_SANDBOX = /^sandbox[0-9a-f]+\.mailgun\.org$/i;
const LOCAL_HOST = /^(localhost|.+\.localhost|.+\.local|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i;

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
  const host = publicHost((env.PUBLIC_APP_URL ?? "").trim());
  if (host && LOCAL_HOST.test(host)) {
    problems.push("PUBLIC_APP_URL points to a local host; every link and image in mail would point there.");
  }
  return problems;
}

/** Start-up check, next to the other assert…Policy calls in server/index.ts. */
export function assertMailDeliverabilityPolicy(env: NodeJS.ProcessEnv = process.env): void {
  const problems = mailDeliverabilityProblems(env);
  if (problems.length > 0) throw new Error(`Mail deliverability policy refused startup: ${problems.join(" ")}`);
}

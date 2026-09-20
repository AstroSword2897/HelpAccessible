/**
 * Mechanical AuthZ inventory for Express `/api` and `/internal` handlers.
 * Generated markdown: `docs/audit/API_AUTHZ_INVENTORY.md`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { api, authApi } from "@shared/routes";

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete" | "use";

export type ChildCheck =
  | "assertChildAccess"
  | "assertOwnsChild"
  | "assertTherapistAccessToChild"
  | "assertPlayCommChildAccess"
  | "none";

export type AuthExceptionKind =
  | "liveness"
  | "readiness"
  | "account_bootstrap"
  | "session_clear"
  | "password_reset"
  | "mailgun_hmac"
  | "synthetics_secret"
  | "invite_token"
  | "feature_disabled_stub"
  | "not_found_fallback"
  | "middleware";

export interface AuthzInventoryEntry {
  file: string;
  method: HttpMethod;
  path: string;
  rawPathArg: string;
  mutates: boolean;
  requireAuth: boolean;
  childCheck: ChildCheck;
  specialAuth: AuthExceptionKind | null;
  exceptionReason: string | null;
}

export interface AuthzInventoryReport {
  generatedAt: string;
  sources: string[];
  entries: AuthzInventoryEntry[];
  undocumentedMutatingGaps: AuthzInventoryEntry[];
  therapistReadUsesOwnsChild: AuthzInventoryEntry[];
}

const MUTATING_METHODS = new Set<HttpMethod>(["post", "put", "patch", "delete", "use"]);

const ROOT = process.cwd();

const EXTRA_SOURCES = ["server/routes.ts", "server/registerPhase4Routes.ts"];

function listSourceFiles(): string[] {
  const dir = join(ROOT, "server/routes");
  const registers = readdirSync(dir)
    .filter((f) => f.startsWith("register") && f.endsWith(".ts") && !f.includes(".test."))
    .map((f) => join("server/routes", f))
    .sort();
  return [...EXTRA_SOURCES, ...registers];
}

function lookup(root: unknown, dotted: string): unknown {
  let cur: unknown = root;
  for (const part of dotted.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function resolvePathArg(arg: string): string {
  const trimmed = arg.trim();
  const quoted = trimmed.match(/^['"`](.+)['"`]$/);
  if (quoted) return quoted[1];

  const ident = trimmed.match(/^(api|authApi)\.([\w.]+)$/);
  if (ident) {
    const root = ident[1] === "api" ? api : authApi;
    const dotted = ident[2];
    const direct = lookup(root, dotted);
    if (typeof direct === "string") return direct;
    if (direct && typeof direct === "object" && "path" in direct && typeof (direct as { path: unknown }).path === "string") {
      return (direct as { path: string }).path;
    }
    if (dotted.endsWith(".path")) {
      const obj = lookup(root, dotted.slice(0, -".path".length));
      if (obj && typeof obj === "object" && "path" in obj && typeof (obj as { path: unknown }).path === "string") {
        return (obj as { path: string }).path;
      }
    }
  }
  return trimmed;
}

function extractFirstArg(src: string, openParenIndex: number): { arg: string; afterArg: number } | null {
  let i = openParenIndex + 1;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (i >= src.length) return null;
  const ch = src[i];
  if (ch === '"' || ch === "'" || ch === "`") {
    let j = i + 1;
    while (j < src.length && src[j] !== ch) {
      if (src[j] === "\\") j += 2;
      else j++;
    }
    return { arg: src.slice(i, j + 1), afterArg: j + 1 };
  }
  let j = i;
  while (j < src.length && /[\w.?]/.test(src[j])) j++;
  if (j === i) return null;
  return { arg: src.slice(i, j), afterArg: j };
}

function extractCallArgs(src: string, openParenIndex: number): string {
  let depth = 1;
  let i = openParenIndex + 1;
  let inStr: string | null = null;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (inStr) {
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === inStr) inStr = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      inStr = c;
      i++;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")") depth--;
    i++;
  }
  return src.slice(openParenIndex + 1, i - 1);
}

function detectChildCheck(args: string): ChildCheck {
  if (/\bassertChildAccess\s*\(/.test(args)) return "assertChildAccess";
  if (/\bassertPlayCommChildAccess\s*\(/.test(args)) return "assertPlayCommChildAccess";
  if (/\bassertTherapistAccessToChild\s*\(/.test(args)) return "assertTherapistAccessToChild";
  if (/\bassertOwnsChild\s*\(/.test(args) || /\bresolveOwnedChildId\s*\(/.test(args)) return "assertOwnsChild";
  return "none";
}

function hasRequireAuth(args: string, fileSrc: string): boolean {
  if (/\brequireAuth\s*\(/.test(args)) return true;
  // Crisis transitions close over requireAuth in a helper registered as the handler.
  if (/\btransition\s*\(/.test(args) && /const transition\s*=/.test(fileSrc) && /\brequireAuth\s*\(/.test(fileSrc)) {
    return true;
  }
  return false;
}

function classifySpecialAuth(entry: {
  path: string;
  method: HttpMethod;
  args: string;
  requireAuth: boolean;
}): { kind: AuthExceptionKind; reason: string } | null {
  if (/apiRateLimit|sessionMiddleware/.test(entry.args) && !/\(\s*_?req/.test(entry.args)) {
    return { kind: "middleware", reason: "Express middleware mount, not a business handler" };
  }
  if (entry.path === "/health" && entry.method === "get") {
    return { kind: "liveness", reason: "Unauthenticated liveness probe" };
  }
  if (entry.path === "/ready" && entry.method === "get") {
    return { kind: "readiness", reason: "Unauthenticated readiness probe" };
  }
  if (/FEATURE_DISABLED/.test(entry.args)) {
    return { kind: "feature_disabled_stub", reason: "Flag-off 404 stub; handlers below are session-gated" };
  }
  if (/API route not found/.test(entry.args)) {
    return { kind: "not_found_fallback", reason: "JSON 404 fallback for unknown /api paths" };
  }
  if (/\brequireSyntheticsSecret\s*\(/.test(entry.args)) {
    return { kind: "synthetics_secret", reason: "Shared synthetics secret (not a user session)" };
  }
  if (/\bverifyWebhookSignature\s*\(/.test(entry.args)) {
    return { kind: "mailgun_hmac", reason: "Mailgun HMAC webhook verification" };
  }
  if (entry.path === "/api/therapist/invites/accept" && entry.method === "post") {
    return { kind: "invite_token", reason: "Invite token creates/links therapist account" };
  }
  if (entry.path === "/api/auth/signup" && entry.method === "post") {
    return { kind: "account_bootstrap", reason: "Public account creation" };
  }
  if (entry.path === "/api/auth/login" && entry.method === "post") {
    return { kind: "account_bootstrap", reason: "Public session bootstrap" };
  }
  if (entry.path === "/api/auth/logout" && entry.method === "post") {
    return { kind: "session_clear", reason: "Clears session cookie; no privileged mutation" };
  }
  if (entry.path === "/api/auth/forgot-password" && entry.method === "post") {
    return { kind: "password_reset", reason: "Public password-reset start" };
  }
  if (entry.path === "/api/auth/verify-reset-otp" && entry.method === "post") {
    return { kind: "password_reset", reason: "Public OTP verification" };
  }
  if (entry.path === "/api/auth/reset-password" && entry.method === "post") {
    return { kind: "password_reset", reason: "Public password-reset completion" };
  }
  return null;
}

function looksLikeRoutePath(path: string): boolean {
  return path.startsWith("/") || path.startsWith("api.") || path.startsWith("authApi.");
}

export function scanApiAuthzInventory(now = new Date()): AuthzInventoryReport {
  const sources = listSourceFiles();
  const entries: AuthzInventoryEntry[] = [];

  for (const file of sources) {
    const src = readFileSync(join(ROOT, file), "utf8");
    const callRe = /\bapp\.(get|post|put|patch|delete|use)\s*\(/g;
    let match: RegExpExecArray | null;
    while ((match = callRe.exec(src)) !== null) {
      const method = match[1] as HttpMethod;
      const openParen = match.index + match[0].length - 1;
      const first = extractFirstArg(src, openParen);
      if (!first) continue;
      const rawPathArg = first.arg;
      const path = resolvePathArg(rawPathArg);
      if (!looksLikeRoutePath(path) && !path.startsWith("/")) continue;

      const args = extractCallArgs(src, openParen);
      const specialEarly = classifySpecialAuth({ path, method, args, requireAuth: false });
      if (specialEarly?.kind === "middleware") continue;

      const requireAuth = hasRequireAuth(args, src);
      const childCheck = detectChildCheck(args);
      const special = classifySpecialAuth({ path, method, args, requireAuth });
      const mutates = MUTATING_METHODS.has(method);

      entries.push({
        file,
        method,
        path,
        rawPathArg,
        mutates,
        requireAuth,
        childCheck,
        specialAuth: special?.kind ?? null,
        exceptionReason: special?.reason ?? null,
      });
    }
  }

  entries.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method) || a.file.localeCompare(b.file));

  const undocumentedMutatingGaps = entries.filter((e) => {
    if (!e.mutates) return false;
    if (e.requireAuth) return false;
    if (e.specialAuth) return false;
    return true;
  });

  const therapistReadUsesOwnsChild = entries.filter(
    (e) => e.method === "get" && e.childCheck === "assertOwnsChild" && e.path.startsWith("/api/"),
  );

  return {
    generatedAt: now.toISOString(),
    sources,
    entries,
    undocumentedMutatingGaps,
    therapistReadUsesOwnsChild,
  };
}

function cell(value: string): string {
  return value.replace(/\|/g, "/").replace(/\n/g, " ");
}

export function renderApiAuthzInventoryMarkdown(report: AuthzInventoryReport): string {
  const lines: string[] = [
    "# API AuthZ inventory",
    "",
    "_Generated by `scripts/generate-api-authz-inventory.ts`. Do not edit by hand._",
    "",
    "Mechanical scan of `app.get|post|put|patch|delete|use` in monolith route modules.",
    "`use` mounts (AAC proxy, feature-disabled stubs, `/api` 404) count as mutating because they handle POST/PUT/PATCH/DELETE.",
    "",
    "A mutating handler is a **gap** unless it calls `requireAuth` or matches a documented exception (public auth bootstrap, Mailgun HMAC, synthetics secret, invite token, 404 stubs).",
    "",
    "**G1 is not PASS from this inventory.** Gaps must be empty; public exceptions stay listed. Sidecar loopback (`aac-service :4002`) is outside this table — see `docs/audit/AAC_HTTP_PROBES.md`.",
    "",
    "## Summary",
    "",
    `| Metric | Count |`,
    `|---|---|`,
    `| Handlers scanned | ${report.entries.length} |`,
    `| Undocumented mutating gaps | ${report.undocumentedMutatingGaps.length} |`,
    `| GET + assertOwnsChild (3B therapist-read input) | ${report.therapistReadUsesOwnsChild.length} |`,
    "",
    "## Sources",
    "",
    ...report.sources.map((s) => `- \`${s}\``),
    "",
    "## Matrix",
    "",
    "| route | method | mutates | requireAuth | child check | special auth |",
    "|---|---|---|---|---|---|",
  ];

  for (const e of report.entries) {
    lines.push(
      `| ${cell(e.path)} | ${e.method} | ${e.mutates ? "yes" : "no"} | ${e.requireAuth ? "yes" : "no"} | ${e.childCheck} | ${cell(e.specialAuth ?? (e.requireAuth ? "session" : "—"))} |`,
    );
  }

  lines.push(
    "",
    "## Undocumented mutating gaps",
    "",
  );

  if (report.undocumentedMutatingGaps.length === 0) {
    lines.push("_None._ Every mutating `/api` and `/internal` handler has `requireAuth` or a documented exception.");
  } else {
    lines.push("| file | method | route |", "|---|---|---|");
    for (const e of report.undocumentedMutatingGaps) {
      lines.push(`| ${cell(e.file)} | ${e.method} | ${cell(e.path)} |`);
    }
  }

  lines.push(
    "",
    "## Therapist-read input (Phase 3B)",
    "",
    "Child-scoped **GET** handlers that still use `assertOwnsChild` will 403 a linked therapist. Do not widen access in 3A.",
    "",
  );

  if (report.therapistReadUsesOwnsChild.length === 0) {
    lines.push("_None._");
  } else {
    lines.push("| file | route | child check |", "|---|---|---|");
    for (const e of report.therapistReadUsesOwnsChild) {
      lines.push(`| ${cell(e.file)} | ${cell(e.path)} | ${e.childCheck} |`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

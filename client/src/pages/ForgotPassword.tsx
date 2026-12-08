import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { PASSWORD_RESET_OTP_MINUTES } from "@shared/passwordReset";
import { authApi } from "@shared/routes";
import { passwordMeetsPolicy, PASSWORD_POLICY_HINT, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from "@shared/passwordPolicy";
import { useToast } from "@/hooks/use-toast";
import { getRecaptchaToken } from "@/lib/recaptcha";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { AuthShell } from "@/components/AuthShell";
import { Clock3, MailCheck, ShieldCheck } from "lucide-react";

type Step = "email" | "otp" | "reset";

const fetchOpts: RequestInit = { credentials: "include" };
const RESEND_COOLDOWN_MS = 30_000;

type ForgotPasswordDeliveryDebug = {
  ok?: boolean;
  provider?: string;
  failureReason?: string | null;
  providerMessageId?: string | null;
  providerLastEvent?: string | null;
  detail?: string | null;
};

function extractDeliveryDebug(body: unknown): ForgotPasswordDeliveryDebug | null {
  if (!body || typeof body !== "object") return null;
  const raw = (body as { deliveryDebug?: unknown }).deliveryDebug;
  if (!raw || typeof raw !== "object") return null;
  return raw as ForgotPasswordDeliveryDebug;
}

function buildDeliveryDebugMessage(debug: ForgotPasswordDeliveryDebug | null): string | null {
  if (!debug) return null;
  if (debug.ok) {
    const provider = debug.provider ? debug.provider.toUpperCase() : "provider";
    const event = debug.providerLastEvent ? ` Latest event: ${debug.providerLastEvent}.` : "";
    const messageId = debug.providerMessageId ? ` Message ID: ${debug.providerMessageId}.` : "";
    return `${provider} accepted the password reset email request.${event}${messageId}`;
  }

  if (debug.detail) return debug.detail;
  if (debug.failureReason === "missing_from") return "EMAIL_FROM is not configured on the server.";
  if (debug.failureReason === "not_configured") return "No password reset mail transport is configured on the server.";
  if (debug.failureReason === "provider_rejected") return "The email provider rejected the password reset request.";
  if (debug.failureReason === "request_failed") return "The password reset email request failed before delivery.";
  return null;
}

function allowMailTransportDebug(search: string): boolean {
  if (!import.meta.env.DEV || typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(search);
    if (params.get("debugMail") === "1") return true;
  } catch {
    // ignore malformed search strings
  }
  try { return window.localStorage.getItem("auxel.debugMailTransport") === "1"; } catch { return false; }
}

function extractResetToken(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const o = body as Record<string, unknown>;
  if (typeof o.resetToken === "string" && o.resetToken.length >= 32) return o.resetToken;
  if (typeof o.reset_token === "string" && o.reset_token.length >= 32) return o.reset_token;
  return null;
}

export default function ForgotPassword() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [deliveryDebugMessage, setDeliveryDebugMessage] = useState<string | null>(null);

  const emailFromUrl = useMemo(() => {
    try {
      return new URLSearchParams(search).get("email")?.trim() ?? "";
    } catch {
      return "";
    }
  }, [search]);

  const mailTransportDebugEnabled = useMemo(() => allowMailTransportDebug(search), [search]);

  useEffect(() => {
    if (emailFromUrl && !email) {
      setEmail(emailFromUrl);
    }
  }, [emailFromUrl, email]);

  useEffect(() => {
    if (step !== "reset") return;
    const id = window.requestAnimationFrame(() => {
      document.getElementById("new-password-field")?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [step]);

  useEffect(() => {
    if (!resendAvailableAt || resendAvailableAt <= Date.now()) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [now, resendAvailableAt]);

  function normalizedEmail(): string {
    return email.trim().toLowerCase();
  }

  const resendCountdownSeconds =
    resendAvailableAt && resendAvailableAt > now ? Math.ceil((resendAvailableAt - now) / 1000) : 0;

  async function requestCode() {
    setError(null);
    setDeliveryDebugMessage(null);
    setPending(true);
    try {
      const em = normalizedEmail();
      // docs/security/CAPTCHA.md: the server checks a v3 token for this action (undefined when no site key is set).
      const recaptchaToken = await getRecaptchaToken("forgot_password");
      const parsed = authApi.forgotPassword.input.safeParse({ email: em, recaptchaToken });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Invalid email");
        return;
      }
      const res = await fetch(authApi.forgotPassword.path, {
        ...fetchOpts,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(mailTransportDebugEnabled ? { "X-Auxel-Debug-Mail": "1" } : {}),
        },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        deliveryStatus?: string;
        deliveryDebug?: ForgotPasswordDeliveryDebug;
      };
      const debugMessage = mailTransportDebugEnabled ? buildDeliveryDebugMessage(extractDeliveryDebug(data)) : null;
      if (!res.ok) {
        if (debugMessage) setDeliveryDebugMessage(debugMessage);
        setError(typeof data.message === "string" ? data.message : "Something went wrong");
        return;
      }
      setEmail(em);
      if (debugMessage) {
        setDeliveryDebugMessage(debugMessage);
      }
      toast({
        title: "Check your email",
        description: `If an account exists, we sent a 6-digit code (valid ${PASSWORD_RESET_OTP_MINUTES} minutes).`,
      });
      setStep("otp");
      setOtp("");
      setResendAvailableAt(Date.now() + RESEND_COOLDOWN_MS);
      setNow(Date.now());
    } catch {
      setError("Couldn’t reach the server.");
    } finally {
      setPending(false);
    }
  }

  async function submitEmail(e: React.FormEvent) {
    e.preventDefault();
    await requestCode();
  }

  async function submitOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const digits = otp.replace(/\D/g, "").slice(0, 6);
    if (digits.length !== 6) {
      setError("Enter all 6 digits.");
      return;
    }
    setPending(true);
    try {
      const em = normalizedEmail();
      if (!em) {
        setError("Enter your email on the previous step.");
        setStep("email");
        return;
      }
      const parsed = authApi.verifyResetOtp.input.safeParse({ email: em, otp: digits });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Invalid code");
        return;
      }
      const res = await fetch(authApi.verifyResetOtp.path, {
        ...fetchOpts,
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(parsed.data),
      });

      let jsonBody: unknown;
      const ct = res.headers.get("content-type") ?? "";
      try {
        if (ct.includes("application/json")) {
          jsonBody = await res.json();
        } else {
          const text = await res.text();
          setError("Unexpected response from server. Try again.");
          console.error("[verify-reset-otp] non-JSON response:", res.status, text.slice(0, 200));
          return;
        }
      } catch {
        setError("Couldn’t read server response.");
        return;
      }

      const token = extractResetToken(jsonBody);
      if (!res.ok || !token) {
        const msg =
          jsonBody &&
          typeof jsonBody === "object" &&
          "message" in jsonBody &&
          typeof (jsonBody as { message: unknown }).message === "string"
            ? (jsonBody as { message: string }).message
            : "Invalid or expired code.";
        setError(msg);
        toast({
          variant: "destructive",
          title: "Verification failed",
          description: msg,
        });
        return;
      }

      setEmail(em);
      setResetToken(token);
      setError(null);
      setStep("reset");
      toast({ title: "Code verified", description: "Enter your new password below." });
    } catch (err) {
      console.error(err);
      setError("Couldn’t reach the server.");
    } finally {
      setPending(false);
    }
  }

  async function submitNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("Passwords don’t match.");
      return;
    }
    if (!passwordMeetsPolicy(password)) {
      setError(PASSWORD_POLICY_HINT);
      return;
    }
    if (!resetToken) {
      setError("Session expired. Start over from the email step.");
      setStep("email");
      return;
    }
    setPending(true);
    try {
      const parsed = authApi.resetPassword.input.safeParse({
        token: resetToken,
        newPassword: password,
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Invalid request");
        return;
      }
      const res = await fetch(authApi.resetPassword.path, {
        ...fetchOpts,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(typeof data.message === "string" ? data.message : "Reset failed");
        toast({
          variant: "destructive",
          title: "Couldn’t update password",
          description: typeof data.message === "string" ? data.message : "Try requesting a new code.",
        });
        return;
      }
      toast({
        title: "Password updated",
        description: "Redirecting to sign in — use your new password to access your account.",
      });
      setLocation("/login?reset=success");
    } catch {
      setError("Couldn’t reach the server.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthShell
      eyebrow="Password recovery"
      title="Recover your caregiver account"
      description="The reset flow stays inside a short, guided sequence: request a code, verify it, then choose a new password."
      highlights={[
        {
          title: "Short-lived verification",
          description: `Codes expire after ${PASSWORD_RESET_OTP_MINUTES} minutes so recovery links and email access stay time-bounded.`,
          icon: <Clock3 className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Mailbox guidance",
          description: "If you do not see the email right away, check spam, promotions, and any security filtering before retrying.",
          icon: <MailCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
        {
          title: "Enumeration-safe messaging",
          description: "AuXel does not confirm whether an account exists for a given email address during recovery.",
          icon: <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />,
        },
      ]}
    >
      <div className="mx-auto w-full max-w-md">
        <h2 className="text-2xl font-display font-bold text-foreground">Forgot password</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {step === "email" && "Enter your caregiver email and we’ll send a 6-digit verification code."}
          {step === "otp" && `Enter the code sent to ${email || "your email"} to continue.`}
          {step === "reset" && "Choose a new password for your caregiver account."}
        </p>

        <div className="mt-6 grid grid-cols-3 gap-2">
          {[
            { id: "email", label: "Email" },
            { id: "otp", label: "Verify" },
            { id: "reset", label: "Reset" },
          ].map((item, index) => {
            const activeIndex = step === "email" ? 0 : step === "otp" ? 1 : 2;
            const isActive = index <= activeIndex;
            return (
              <div
                key={item.id}
                className={`rounded-2xl px-3 py-3 text-center text-sm font-medium ${
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground"
                }`}
              >
                {item.label}
              </div>
            );
          })}
        </div>

        {step === "email" && (
          <form onSubmit={submitEmail} className="mt-6 space-y-5">
            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium text-foreground">
                Email address
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="you@example.com"
                className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
              />
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
              A verification code will only be sent if this email belongs to an existing caregiver account. If you
              don’t see the email, check spam or promotions before requesting another code.
            </div>
            {mailTransportDebugEnabled && deliveryDebugMessage && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
                Delivery diagnostics: {deliveryDebugMessage}
              </div>
            )}
            {error && (
              <p className="text-sm font-medium text-destructive" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-2xl bg-primary py-3 font-semibold text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-50"
            >
              {pending ? "Sending…" : "Send verification code"}
            </button>
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={submitOtp} className="mt-6 space-y-5">
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-muted/20 px-4 py-5">
              <label className="text-sm font-medium text-foreground">6-digit code</label>
              <InputOTP
                maxLength={6}
                value={otp}
                onChange={(v) => setOtp(v.replace(/\D/g, ""))}
                inputMode="numeric"
                pattern="^[0-9]*$"
                containerClassName="justify-center"
              >
                <InputOTPGroup>
                  <InputOTPSlot index={0} />
                  <InputOTPSlot index={1} />
                  <InputOTPSlot index={2} />
                  <InputOTPSlot index={3} />
                  <InputOTPSlot index={4} />
                  <InputOTPSlot index={5} />
                </InputOTPGroup>
              </InputOTP>
              <p className="text-center text-xs leading-5 text-muted-foreground">
                The code stays valid for {PASSWORD_RESET_OTP_MINUTES} minutes. If it expires, request a fresh one below.
              </p>
            </div>
            {error && (
              <p className="text-center text-sm font-medium text-destructive" role="alert">
                {error}
              </p>
            )}
            {mailTransportDebugEnabled && deliveryDebugMessage && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
                Delivery diagnostics: {deliveryDebugMessage}
              </div>
            )}
            <button
              type="submit"
              disabled={pending || otp.replace(/\D/g, "").length !== 6}
              className="w-full rounded-2xl bg-primary py-3 font-semibold text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-50"
            >
              {pending ? "Verifying…" : "Verify code & continue"}
            </button>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                className="rounded-2xl border border-border px-4 py-3 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                onClick={() => {
                  setStep("email");
                  setOtp("");
                  setError(null);
                }}
              >
                Use a different email
              </button>
              <button
                type="button"
                disabled={pending || resendCountdownSeconds > 0}
                onClick={() => void requestCode()}
                className="rounded-2xl border border-border px-4 py-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
              >
                {resendCountdownSeconds > 0 ? `Resend available in ${resendCountdownSeconds}s` : "Resend code"}
              </button>
            </div>
          </form>
        )}

        {step === "reset" && (
          <form onSubmit={submitNewPassword} className="mt-6 space-y-5" id="reset-password-form">
            <div>
              <label htmlFor="new-password-field" className="mb-1 block text-sm font-medium text-foreground">
                New password
              </label>
              <input
                id="new-password-field"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                autoComplete="new-password"
                placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
                className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
              />
              <p className="mt-1 text-xs text-muted-foreground">{PASSWORD_POLICY_HINT}</p>
            </div>
            <div>
              <label htmlFor="confirm" className="mb-1 block text-sm font-medium text-foreground">
                Confirm password
              </label>
              <input
                id="confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
                autoComplete="new-password"
                className="w-full rounded-2xl border-2 border-border bg-background px-4 py-3 placeholder:text-muted-foreground/60"
              />
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
              Choose a password unique to this caregiver account. If verification expires before you save, start again from the
              email step.
            </div>
            {error && (
              <p className="text-sm font-medium text-destructive" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-2xl bg-primary py-3 font-semibold text-primary-foreground transition-opacity hover:bg-primary/90 disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save password"}
            </button>
          </form>
        )}
      </div>
      <div className="space-y-2 text-center">
        <p className="text-sm text-muted-foreground">
          <Link href="/login" className="font-medium text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
        {mailTransportDebugEnabled && (
          <p className="mx-auto max-w-sm text-xs text-muted-foreground">
            Mail transport diagnostics are enabled for this page. Remove `debugMail=1` or clear
            `auxel.debugMailTransport` to hide provider details again.
          </p>
        )}
      </div>
    </AuthShell>
  );
}

const SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
const SCRIPT_URL = "https://www.google.com/recaptcha/api.js";

declare global {
  interface Window {
    grecaptcha?: {
      ready: (cb: () => void) => void;
      execute: (siteKey: string, options: { action: string }) => Promise<string>;
      render?: (container: string | HTMLElement, params: { sitekey: string; size?: "compact" | "normal" }) => number;
      getResponse?: (widgetId?: number) => string;
      reset?: (widgetId?: number) => void;
    };
  }
}

function loadScript(): Promise<void> {
  if (window.grecaptcha) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SITE_KEY ? `${SCRIPT_URL}?render=${SITE_KEY}` : "";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("reCAPTCHA script failed to load"));
    document.head.appendChild(script);
  });
}

export async function getRecaptchaToken(action: string): Promise<string | undefined> {
  if (!SITE_KEY) return undefined;
  try {
    await loadScript();
    await new Promise<void>((r) => window.grecaptcha?.ready(r) ?? r());
    return await window.grecaptcha!.execute(SITE_KEY, { action });
  } catch {
    return undefined;
  }
}

import { useEffect, useRef, useState } from "react";

const V2_SITE_KEY = import.meta.env.VITE_RECAPTCHA_V2_SITE_KEY as string | undefined;
const SCRIPT_URL = "https://www.google.com/recaptcha/api.js";

declare global {
  interface Window {
    onRecaptchaV2Load?: () => void;
  }
}

export function getRecaptchaV2Token(): string | undefined {
  if (!V2_SITE_KEY || !window.grecaptcha?.getResponse) return undefined;
  const el = document.querySelector("[data-recaptcha-v2-widget-id]");
  const id = el ? Number((el as HTMLElement).getAttribute("data-recaptcha-v2-widget-id")) : undefined;
  const token = window.grecaptcha.getResponse(id);
  return token || undefined;
}

export function resetRecaptchaV2() {
  if (!window.grecaptcha?.reset) return;
  const el = document.querySelector("[data-recaptcha-v2-widget-id]");
  const id = el ? Number((el as HTMLElement).getAttribute("data-recaptcha-v2-widget-id")) : undefined;
  window.grecaptcha.reset(id);
}

interface RecaptchaV2Props {
  onReady?: () => void;
}

export function RecaptchaV2({ onReady }: RecaptchaV2Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  // A widget that cannot load is shown as an error: otherwise the caregiver sees nothing (or "Loading…" forever)
  // and sign-in fails with "Please complete the reCAPTCHA checkbox".
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!V2_SITE_KEY || !containerRef.current) {
      onReady?.();
      return;
    }
    const el = containerRef.current;
    if (el.getAttribute("data-rendered")) {
      setReady(true);
      onReady?.();
      return;
    }

    function render() {
      if (!V2_SITE_KEY || !window.grecaptcha?.render || !el || el.getAttribute("data-rendered")) return;
      try {
        const widgetId = window.grecaptcha.render(el, { sitekey: V2_SITE_KEY, size: "normal" });
        el.setAttribute("data-rendered", "true");
        el.setAttribute("data-recaptcha-v2-widget-id", String(widgetId));
        setReady(true);
        onReady?.();
      } catch (err) {
        console.warn("[recaptcha-v2] widget failed to render", err instanceof Error ? err.message : err);
        setFailed(true);
      }
    }

    if (window.grecaptcha) {
      window.grecaptcha.ready(render);
      return;
    }
    window.onRecaptchaV2Load = render;
    const script = document.createElement("script");
    script.src = `${SCRIPT_URL}?onload=onRecaptchaV2Load&render=explicit`;
    script.async = true;
    script.defer = true;
    script.onerror = () => setFailed(true);
    document.head.appendChild(script);
    return () => {
      window.onRecaptchaV2Load = undefined;
    };
  }, [onReady]);

  if (!V2_SITE_KEY) return null;
  return (
    <div className="flex justify-center min-h-[78px] items-center">
      <div ref={containerRef} className="inline-block" />
      {failed ? (
        <span role="alert" className="text-sm text-destructive">
          The reCAPTCHA checkbox couldn't load. Check your connection, then refresh the page.
        </span>
      ) : (
        !ready && <span className="text-sm text-muted-foreground">Loading reCAPTCHA…</span>
      )}
    </div>
  );
}

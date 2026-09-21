type ApiFetchOptions = RequestInit & {
  /**
   * What to do when the server returns 401.
   * - "redirect": send user to /login
   * - "throw": throw an error
   */
  on401?: "redirect" | "throw";
  /** Abort the request after this many ms when no `signal` was provided. */
  timeoutMs?: number;
};

const PUBLIC_PATHS = new Set(["/login", "/signup", "/forgot-password", "/reset-password"]);

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

function hasMessage(body: unknown): body is { message: string } {
  return (
    typeof body === "object" &&
    body !== null &&
    typeof (body as Record<string, unknown>).message === "string"
  );
}

async function safeJson(res: Response): Promise<unknown> {
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function messageFromBody(body: unknown, fallback: string): string {
  return hasMessage(body) ? body.message : fallback;
}

function redirectToLoginIfNeeded(): void {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  if (!PUBLIC_PATHS.has(path)) {
    window.location.href = "/login";
  }
}

export async function apiFetch<T>(url: string, options?: ApiFetchOptions): Promise<T> {
  const { on401 = "redirect", timeoutMs, signal: callerSignal, ...init } = options ?? {};

  let signal = callerSignal;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  if (timeoutMs != null && timeoutMs > 0 && !callerSignal) {
    const controller = new AbortController();
    signal = controller.signal;
    timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  }

  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", ...init, signal });
  } catch (err) {
    // #region agent log
    fetch('http://127.0.0.1:7782/ingest/acd4639f-7e30-43ab-8293-490704ef7357',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'26eb48'},body:JSON.stringify({sessionId:'26eb48',runId:'apiFetch',hypothesisId:'F1',location:'apiFetch.ts:network',message:'fetch threw; normalizing to ApiError',data:{url,errName:err instanceof Error?err.name:'unknown'},timestamp:Date.now()})}).catch(()=>{});
    // #endregion
    throw new ApiError(0, err instanceof Error ? err.message : "Network error");
  } finally {
    if (timeoutId != null) clearTimeout(timeoutId);
  }

  if (res.status === 401) {
    const body = await safeJson(res);
    const message = messageFromBody(body, "Unauthorized");
    if (on401 === "redirect") {
      redirectToLoginIfNeeded();
    }
    throw new ApiError(401, message, body);
  }

  if (!res.ok) {
    const body = await safeJson(res);
    const message = messageFromBody(body, res.statusText || "Request failed");
    // #region agent log
    fetch('http://127.0.0.1:7782/ingest/acd4639f-7e30-43ab-8293-490704ef7357',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'26eb48'},body:JSON.stringify({sessionId:'26eb48',runId:'apiFetch',hypothesisId:'F2',location:'apiFetch.ts:!ok',message:'non-OK response as ApiError',data:{url,status:res.status,message:message.slice(0,120)},timestamp:Date.now()})}).catch(()=>{});
    // #endregion
    throw new ApiError(res.status, message, body);
  }

  if (res.status === 204) return undefined as T;
  const data = await safeJson(res);
  if (data === null) throw new ApiError(res.status, "Expected JSON response");
  return data as T;
}

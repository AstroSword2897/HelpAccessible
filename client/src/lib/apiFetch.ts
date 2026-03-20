type ApiFetchOptions = RequestInit & {
  /**
   * What to do when the server returns 401.
   * - "redirect": send user to /login
   * - "throw": throw an error
   */
  on401?: "redirect" | "throw";
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function safeJson(res: Response): Promise<unknown> {
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) return null;
  return res.json().catch(() => null);
}

export async function apiFetch<T>(url: string, options?: ApiFetchOptions): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...options });

  if (res.status === 401) {
    const behavior = options?.on401 ?? "redirect";
    if (behavior === "redirect") {
      const path = window.location.pathname;
      // Avoid reload loop when already on auth pages
      if (
        path !== "/login" &&
        path !== "/signup" &&
        path !== "/forgot-password" &&
        path !== "/reset-password"
      ) {
        window.location.href = "/login";
      }
    }
    throw new ApiError(401, "Unauthorized");
  }

  if (!res.ok) {
    const body = await safeJson(res);
    const message =
      typeof body === "object" && body && "message" in body && typeof (body as any).message === "string"
        ? (body as any).message
        : res.statusText || "Request failed";
    throw new ApiError(res.status, message);
  }

  // Some endpoints may return empty bodies (204, etc.)
  if (res.status === 204) return undefined as T;

  return (await res.json()) as T;
}


/** Client-facing error body. Never leak internals on 5xx. */
export function clientErrorMessage(status: number, err: { message?: string } | undefined): string {
  if (status >= 500) return "Internal Server Error";
  return err?.message || "Internal Server Error";
}

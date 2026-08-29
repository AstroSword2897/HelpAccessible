import type { AuthError, AuthErrorCode } from "@shared/auth-service/schemas";

export function authError(
  code: AuthErrorCode,
  message: string,
  requestId: string,
): AuthError {
  return { code, message, requestId };
}

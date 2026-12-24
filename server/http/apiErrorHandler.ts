import type { NextFunction, Request, Response } from "express";
import type { Logger } from "pino";
import { clientErrorMessage } from "../security/clientErrorMessage";

const MIN_ERROR_STATUS = 400;
const MIN_SERVER_ERROR_STATUS = 500;
const MAX_ERROR_STATUS = 599;

/** B-1: an error's own status when it is an HTTP error status (400–599); anything else is a 500 failure. */
export function httpErrorStatus(err: unknown): number {
  const e = err as { status?: unknown; statusCode?: unknown } | null | undefined;
  const status = e?.status ?? e?.statusCode;
  return typeof status === "number" && Number.isInteger(status) && status >= MIN_ERROR_STATUS && status <= MAX_ERROR_STATUS
    ? status
    : MIN_SERVER_ERROR_STATUS;
}

function errorTypeOf(err: unknown): string | undefined {
  return err instanceof Error ? err.name : undefined;
}

/** body-parser's machine code (e.g. "entity.parse.failed"); its message and `body` can carry user input. */
function errorCodeOf(err: unknown): string | undefined {
  const type = (err as { type?: unknown } | null | undefined)?.type;
  return typeof type === "string" ? type : undefined;
}

/**
 * B-1: the final Express error handler. Every error is logged through the structured logger, never console.error:
 * - 4xx is an intended answer: an `info` line with its real status, no stack, no message, no body.
 * - 5xx is a real failure: an `error` line with type, message and stack. The client never sees the internal message.
 * The response body is unchanged: `{ message }` (clientErrorMessage hides 5xx internals).
 */
export function createApiErrorHandler(logger: Pick<Logger, "info" | "error">) {
  return (err: unknown, req: Request, res: Response, next: NextFunction) => {
    const status = httpErrorStatus(err);
    const fields = { method: req.method, path: req.path, status_code: status };

    if (status >= MIN_SERVER_ERROR_STATUS) {
      logger.error({ event_type: "http_unhandled_error", ...fields, err }, `${req.method} ${req.path} ${status} unhandled error`);
    } else {
      logger.info(
        { event_type: "http_handled_error", ...fields, error_type: errorTypeOf(err), error_code: errorCodeOf(err) },
        `${req.method} ${req.path} ${status} handled error`,
      );
    }

    if (res.headersSent) {
      return next(err);
    }
    return res.status(status).json({ message: clientErrorMessage(status, err as { message?: string } | undefined) });
  };
}

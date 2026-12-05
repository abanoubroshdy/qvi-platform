export const CLIENT_ERROR_MESSAGE_MAX_CHARS = 8_000;
export const CLIENT_ERROR_STACK_MAX_CHARS = 32_000;
export const CLIENT_ERROR_CODE_MAX_CHARS = 128;
export const CLIENT_ERROR_APP_VERSION_MAX_CHARS = 64;
export const CLIENT_ERROR_OS_MAX_CHARS = 128;
export const TELEMETRY_DAILY_CLIENT_ERROR_QUOTA = 200;

export type ClientErrorBody = {
  app_version?: string | null;
  os?: string | null;
  error_code?: string | null;
  message?: string | null;
  stack?: string | null;
  details?: Record<string, unknown> | null;
};

export type ValidatedClientError = {
  appVersion: string | null;
  os: string | null;
  errorCode: string;
  message: string;
  details: Record<string, unknown>;
};

function trimOptional(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

export function validateClientErrorBody(body: ClientErrorBody): { ok: true; value: ValidatedClientError } | { ok: false; error: string; errorCode: string } {
  const errorCode = trimOptional(body.error_code, CLIENT_ERROR_CODE_MAX_CHARS);
  if (!errorCode) {
    return { ok: false, error: "error_code is required.", errorCode: "invalid_request" };
  }

  const messageRaw = typeof body.message === "string" ? body.message.trim() : "";
  if (!messageRaw) {
    return { ok: false, error: "message is required.", errorCode: "invalid_request" };
  }
  const message = messageRaw.slice(0, CLIENT_ERROR_MESSAGE_MAX_CHARS);

  const details: Record<string, unknown> =
    body.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? { ...body.details }
      : {};

  if (typeof body.stack === "string" && body.stack.trim()) {
    details.stack = body.stack.trim().slice(0, CLIENT_ERROR_STACK_MAX_CHARS);
  }

  let detailsJson: string;
  try {
    detailsJson = JSON.stringify(details);
  } catch {
    return { ok: false, error: "details must be JSON-serializable.", errorCode: "invalid_request" };
  }
  if (detailsJson.length > CLIENT_ERROR_STACK_MAX_CHARS + 4_096) {
    return { ok: false, error: "details payload is too large.", errorCode: "payload_too_large" };
  }

  return {
    ok: true,
    value: {
      appVersion: trimOptional(body.app_version, CLIENT_ERROR_APP_VERSION_MAX_CHARS),
      os: trimOptional(body.os, CLIENT_ERROR_OS_MAX_CHARS),
      errorCode,
      message,
      details,
    },
  };
}
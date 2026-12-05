import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { checkLicenseRateLimit, rateLimitKey } from "@/lib/licensing/rate-limit";
import { clientIp, jsonResponse } from "@/lib/licensing/http";
import { resolveNeyoraTelemetryPrincipal } from "@/lib/neyora/telemetry/auth";
import {
  TELEMETRY_DAILY_CLIENT_ERROR_QUOTA,
  validateClientErrorBody,
  type ClientErrorBody,
} from "@/lib/neyora/telemetry/client-errors";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!checkLicenseRateLimit(rateLimitKey(ip, "neyora-telemetry-errors"))) {
    return jsonResponse({ ok: false, error: "Too many requests.", errorCode: "rate_limit" }, 429);
  }

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ ok: false, error: "Service is not configured.", errorCode: "not_configured" }, 503);
  }

  const principal = await resolveNeyoraTelemetryPrincipal(client, request);
  if (!principal) {
    return jsonResponse({ ok: false, error: "Unauthorized.", errorCode: "unauthorized" }, 401);
  }

  let body: ClientErrorBody;
  try {
    body = (await request.json()) as ClientErrorBody;
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body.", errorCode: "invalid_request" }, 400);
  }

  const validated = validateClientErrorBody(body);
  if (!validated.ok) {
    return jsonResponse({ ok: false, error: validated.error, errorCode: validated.errorCode }, 400);
  }

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count } = await client
    .from("neyora_client_errors")
    .select("id", { count: "exact", head: true })
    .eq("user_id", principal.userId)
    .gte("created_at", since.toISOString());
  if ((count ?? 0) >= TELEMETRY_DAILY_CLIENT_ERROR_QUOTA) {
    return jsonResponse({ ok: false, error: "Daily error report quota exceeded.", errorCode: "daily_quota_exceeded" }, 429);
  }

  const { data: row, error } = await client
    .from("neyora_client_errors")
    .insert({
      user_id: principal.userId,
      email: principal.email,
      app_version: validated.value.appVersion,
      os: validated.value.os,
      error_code: validated.value.errorCode,
      message: validated.value.message,
      details: validated.value.details,
    })
    .select("id, created_at")
    .single();

  if (error || !row) {
    return jsonResponse({ ok: false, error: "Could not record error.", errorCode: "server_error" }, 500);
  }

  return jsonResponse({ ok: true, id: row.id, created_at: row.created_at }, 201);
}
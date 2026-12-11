import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { checkLicenseRateLimit, rateLimitKey } from "@/lib/licensing/rate-limit";
import { clientIp, jsonResponse } from "@/lib/licensing/http";
import { resolveNeyoraTelemetryPrincipal } from "@/lib/neyora/telemetry/auth";
import { NEYORA_ERASURE_SLA_DAYS, TELEMETRY_DAILY_DELETE_QUOTA } from "@/lib/neyora/telemetry/constants";

export const dynamic = "force-dynamic";

type DeleteBody = {
  install_id?: string | null;
  account_id_hash?: string | null;
  scope?: string;
};

/**
 * Self-serve "delete my data" from the Neyora desktop app (Settings → Privacy & Data).
 *
 * Synchronous part (this request): records the erasure request, marks every submission of the user as
 * `erasure_requested` (excluded from all exports immediately) and turns optional chat sharing off.
 * Asynchronous part (scheduled job, see docs/worker_chat_telemetry/README.md): deletes the R2 objects
 * and sets the request to `completed` within NEYORA_ERASURE_SLA_DAYS.
 */
export async function POST(request: Request) {
  const ip = clientIp(request);
  if (!checkLicenseRateLimit(rateLimitKey(ip, "neyora-telemetry-delete"))) {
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

  let body: DeleteBody = {};
  try {
    body = ((await request.json()) as DeleteBody) ?? {};
  } catch {
    // empty body is fine: scope defaults to "all"
  }

  const installId = typeof body.install_id === "string" ? body.install_id.slice(0, 64) : null;
  const accountHash = typeof body.account_id_hash === "string" ? body.account_id_hash.slice(0, 128) : null;

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count } = await client
    .from("neyora_telemetry_deletion_requests")
    .select("id", { count: "exact", head: true })
    .eq("user_id", principal.userId)
    .gte("created_at", since.toISOString());
  if ((count ?? 0) >= TELEMETRY_DAILY_DELETE_QUOTA) {
    return jsonResponse({ ok: false, error: "Daily delete quota exceeded.", errorCode: "daily_quota_exceeded" }, 429);
  }

  const dueBy = new Date(Date.now() + NEYORA_ERASURE_SLA_DAYS * 24 * 3600 * 1000).toISOString();
  const { data: req, error: insertError } = await client
    .from("neyora_telemetry_deletion_requests")
    .insert({
      user_id: principal.userId,
      license_id: principal.licenseId,
      install_id: installId,
      account_id_hash: accountHash,
      scope: "all",
      status: "pending",
      due_by: dueBy,
    })
    .select("id")
    .single();
  if (insertError || !req) {
    return jsonResponse({ ok: false, error: "Could not record the request.", errorCode: "server_error" }, 500);
  }

  await client
    .from("neyora_training_submissions")
    .update({ status: "erasure_requested" })
    .eq("user_id", principal.userId)
    .neq("status", "erased");

  // Optional sharing off (trial chat sharing stays a trial condition; the app keeps sending new turns on trial).
  await client
    .from("profiles")
    .update({
      chat_data_consent: false,
      training_metadata_consent: false,
      training_audio_consent: false,
      correction_midi_consent: false,
      full_session_audio_consent: false,
      training_consent_updated_at: new Date().toISOString(),
    })
    .eq("id", principal.userId);

  return jsonResponse({ ok: true, request_id: req.id, due_by: dueBy }, 200);
}

import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { jsonResponse } from "@/lib/licensing/http";
import { NEYORA_ERASURE_CRON_BATCH_REQUESTS } from "@/lib/neyora/telemetry/constants";
import { deleteR2TelemetryObject } from "@/lib/r2-presign";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorizeCron(request: Request): Response | null {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return jsonResponse({ ok: false, error: "CRON_SECRET is not configured." }, 500);
  }
  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${secret}`) {
    return jsonResponse({ ok: false, error: "Unauthorized." }, 401);
  }
  return null;
}

type DeletionRequestRow = {
  id: string;
  user_id: string;
};

type SubmissionRow = {
  id: string;
  r2_key: string;
};

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ ok: false, error: "Service is not configured." }, 503);
  }

  const { data: pending, error: listError } = await client
    .from("neyora_telemetry_deletion_requests")
    .select("id, user_id")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(NEYORA_ERASURE_CRON_BATCH_REQUESTS);

  if (listError) {
    return jsonResponse({ ok: false, error: listError.message }, 500);
  }

  const requests = (pending ?? []) as DeletionRequestRow[];
  let completed = 0;
  let failed = 0;
  let objectsDeleted = 0;

  for (const req of requests) {
    try {
      const { data: submissions, error: subError } = await client
        .from("neyora_training_submissions")
        .select("id, r2_key")
        .eq("user_id", req.user_id)
        .eq("status", "erasure_requested");

      if (subError) throw new Error(subError.message);

      const rows = (submissions ?? []) as SubmissionRow[];
      let deletedCount = 0;

      for (const row of rows) {
        const key = row.r2_key?.trim();
        if (!key) continue;
        const removed = await deleteR2TelemetryObject(key);
        if (!removed) throw new Error(`R2 delete failed for submission ${row.id}`);
        deletedCount += 1;
      }

      if (rows.length > 0) {
        const { error: eraseError } = await client
          .from("neyora_training_submissions")
          .update({ status: "erased" })
          .eq("user_id", req.user_id)
          .eq("status", "erasure_requested");
        if (eraseError) throw new Error(eraseError.message);
      }

      const completedAt = new Date().toISOString();
      const { error: reqError } = await client
        .from("neyora_telemetry_deletion_requests")
        .update({
          status: "completed",
          objects_deleted: deletedCount,
          completed_at: completedAt,
          error: null,
        })
        .eq("id", req.id)
        .eq("status", "pending");
      if (reqError) throw new Error(reqError.message);

      completed += 1;
      objectsDeleted += deletedCount;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      await client
        .from("neyora_telemetry_deletion_requests")
        .update({ status: "failed", error: message.slice(0, 2000) })
        .eq("id", req.id)
        .eq("status", "pending");
      failed += 1;
    }
  }

  return jsonResponse({
    ok: true,
    processed: requests.length,
    completed,
    failed,
    objects_deleted: objectsDeleted,
  });
}
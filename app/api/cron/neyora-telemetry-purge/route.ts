import { authorizeCron } from "@/lib/cron/auth";
import { NEYORA_ERASURE_CRON_BATCH_REQUESTS } from "@/lib/neyora/telemetry/constants";
import { advanceExportBuild } from "@/lib/neyora/export/build-export";
import {
  purgeConfirmedExportPackages,
  purgeExpiredExportPackages,
  purgeRawTelemetry,
} from "@/lib/neyora/export/purge-raw";
import { jsonResponse } from "@/lib/licensing/http";
import { deleteR2TelemetryObject } from "@/lib/r2-presign";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type DeletionRequestRow = {
  id: string;
  user_id: string;
};

type SubmissionRow = {
  id: string;
  r2_key: string;
};

async function processErasureQueue(
  client: NonNullable<ReturnType<typeof createServiceSupabaseClient>>,
) {
  const { data: pending, error: listError } = await client
    .from("neyora_telemetry_deletion_requests")
    .select("id, user_id")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(NEYORA_ERASURE_CRON_BATCH_REQUESTS);

  if (listError) {
    return { error: listError.message, processed: 0, completed: 0, failed: 0, objects_deleted: 0 };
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

      const CORRECTION_ERASE_BATCH = 100;
      for (;;) {
        const { data: correctionRows, error: correctionListError } = await client
          .from("neyora_corrections")
          .select("id, midi_r2_key")
          .eq("account_id", req.user_id)
          .limit(CORRECTION_ERASE_BATCH);
        if (correctionListError) throw new Error(correctionListError.message);
        const batch = correctionRows ?? [];
        if (batch.length === 0) break;

        const idsToDelete: string[] = [];
        for (const row of batch) {
          const id = (row as { id: string }).id;
          const key = (row as { midi_r2_key?: string | null }).midi_r2_key?.trim();
          if (!key) {
            idsToDelete.push(id);
            continue;
          }
          const removed = await deleteR2TelemetryObject(key);
          if (!removed) throw new Error(`R2 delete failed for correction ${id}`);
          deletedCount += 1;
          idsToDelete.push(id);
        }

        const { error: corrDelError } = await client
          .from("neyora_corrections")
          .delete()
          .in("id", idsToDelete);
        if (corrDelError) throw new Error(corrDelError.message);

        if (batch.length < CORRECTION_ERASE_BATCH) break;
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

  return {
    processed: requests.length,
    completed,
    failed,
    objects_deleted: objectsDeleted,
  };
}

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ ok: false, error: "Service is not configured." }, 503);
  }

  const erasure = await processErasureQueue(client);

  const { data: building } = await client
    .from("neyora_export_packages")
    .select("id")
    .eq("status", "building")
    .limit(1)
    .maybeSingle();
  let exportResume: { package_id: string; done: boolean } | null = null;
  if (building?.id) {
    const step = await advanceExportBuild(client, building.id as string);
    exportResume = { package_id: building.id as string, done: step.done };
  }

  const expiredPackages = await purgeExpiredExportPackages(client);
  const confirmedPackages = await purgeConfirmedExportPackages(client);
  let rawPurge;
  try {
    rawPurge = await purgeRawTelemetry(client);
  } catch (err) {
    rawPurge = {
      error: err instanceof Error ? err.message : "raw purge failed",
    };
  }

  return jsonResponse({
    ok: true,
    erasure,
    export_resume: exportResume,
    export_packages_expired: expiredPackages,
    export_packages_confirmed: confirmedPackages,
    raw_purge: rawPurge,
  });
}
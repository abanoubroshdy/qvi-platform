import type { SupabaseClient } from "@supabase/supabase-js";
import { computeRawPurgeBefore, rawRetentionCutoff } from "@/lib/neyora/export/retention";
import { deleteR2TelemetryObject } from "@/lib/r2-presign";

type SubmissionPurgeRow = { id: string; r2_key: string; status: string };

const PURGE_BATCH = 100;

export async function purgeExpiredExportPackages(
  client: SupabaseClient,
): Promise<{ packages: number; objects: number }> {
  const now = new Date().toISOString();
  const { data: expired } = await client
    .from("neyora_export_packages")
    .select("id, r2_prefix, manifest, status")
    .in("status", ["ready", "failed"])
    .lte("expires_at", now)
    .limit(20);

  let objects = 0;
  for (const pkg of expired ?? []) {
    const prefix = (pkg as { r2_prefix: string }).r2_prefix;
    if (prefix) {
      const manifest = (pkg as { manifest?: { parts?: { key: string }[] } }).manifest;
      const keys = new Set<string>();
      for (const part of manifest?.parts ?? []) {
        if (part.key) keys.add(part.key);
      }
      const audioKey = (manifest as { audio_zip?: { key?: string } } | undefined)?.audio_zip?.key;
      if (audioKey) keys.add(audioKey);
      keys.add(`${prefix}manifest.json`);
      for (const key of Array.from(keys)) {
        try {
          await deleteR2TelemetryObject(key);
          objects += 1;
        } catch {
          // best-effort
        }
      }
    }
    await client
      .from("neyora_export_packages")
      .update({ status: "deleted", deleted_at: now })
      .eq("id", (pkg as { id: string }).id);
  }
  return { packages: expired?.length ?? 0, objects };
}

export async function purgeConfirmedExportPackages(
  client: SupabaseClient,
): Promise<number> {
  const { data } = await client
    .from("neyora_export_packages")
    .select("id, r2_prefix, manifest")
    .eq("status", "ready")
    .not("download_confirmed_at", "is", null)
    .is("deleted_at", null)
    .limit(20);

  let count = 0;
  const now = new Date().toISOString();
  for (const pkg of data ?? []) {
    const manifest = (pkg as { manifest?: { parts?: { key: string }[]; audio_zip?: { key?: string } } }).manifest;
    const keys = new Set<string>();
    for (const part of manifest?.parts ?? []) {
      if (part.key) keys.add(part.key);
    }
    if (manifest?.audio_zip?.key) keys.add(manifest.audio_zip.key);
    keys.add(`${(pkg as { r2_prefix: string }).r2_prefix}manifest.json`);
    for (const key of Array.from(keys)) {
      try {
        await deleteR2TelemetryObject(key);
      } catch {
        // continue
      }
    }
    await client
      .from("neyora_export_packages")
      .update({ status: "deleted", deleted_at: now })
      .eq("id", (pkg as { id: string }).id);
    count += 1;
  }
  return count;
}

export async function purgeRawTelemetry(
  client: SupabaseClient,
): Promise<{
  purge_before: string;
  submissions_deleted: number;
  corrections_deleted: number;
  client_errors_deleted: number;
  r2_objects_deleted: number;
}> {
  const retentionCutoff = rawRetentionCutoff();
  const { data: latestReady } = await client
    .from("neyora_export_packages")
    .select("cutoff_to")
    .eq("status", "ready")
    .order("cutoff_to", { ascending: false })
    .limit(1)
    .maybeSingle();

  const latestReadyCutoffTo = latestReady?.cutoff_to
    ? new Date(latestReady.cutoff_to as string)
    : null;
  const purgeBefore = computeRawPurgeBefore({ retentionCutoff, latestReadyCutoffTo });
  const purgeIso = purgeBefore.toISOString();

  let submissionsDeleted = 0;
  let r2ObjectsDeleted = 0;

  for (;;) {
    const { data: rows } = await client
      .from("neyora_training_submissions")
      .select("id, r2_key, status")
      .lt("created_at", purgeIso)
      .neq("status", "erased")
      .limit(PURGE_BATCH);

    const batch = (rows ?? []) as SubmissionPurgeRow[];
    if (batch.length === 0) break;

    for (const row of batch) {
      const key = row.r2_key?.trim();
      if (key && row.status !== "erased") {
        try {
          await deleteR2TelemetryObject(key);
          r2ObjectsDeleted += 1;
        } catch {
          // skip R2 failure; row delete retries next day
        }
      }
    }
    const ids = batch.map((r) => r.id);
    const { error } = await client.from("neyora_training_submissions").delete().in("id", ids);
    if (error) throw new Error(error.message);
    submissionsDeleted += ids.length;
    if (batch.length < PURGE_BATCH) break;
  }

  const { count: clientErrorsDeleted, error: errDel } = await client
    .from("neyora_client_errors")
    .delete({ count: "exact" })
    .lt("created_at", purgeIso);
  if (errDel) throw new Error(errDel.message);

  let correctionsDeleted = 0;
  for (;;) {
    const { data: correctionRows } = await client
      .from("neyora_corrections")
      .select("id, midi_r2_key")
      .lt("created_at", purgeIso)
      .limit(PURGE_BATCH);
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
      try {
        const removed = await deleteR2TelemetryObject(key);
        if (!removed) continue;
        r2ObjectsDeleted += 1;
        idsToDelete.push(id);
      } catch {
        // retry next purge run
      }
    }
    if (idsToDelete.length === 0) {
      if (batch.length < PURGE_BATCH) break;
      continue;
    }
    const { error } = await client.from("neyora_corrections").delete().in("id", idsToDelete);
    if (error) throw new Error(error.message);
    correctionsDeleted += idsToDelete.length;
    if (batch.length < PURGE_BATCH) break;
  }

  return {
    purge_before: purgeIso,
    submissions_deleted: submissionsDeleted,
    corrections_deleted: correctionsDeleted,
    client_errors_deleted: clientErrorsDeleted ?? 0,
    r2_objects_deleted: r2ObjectsDeleted,
  };
}
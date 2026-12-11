import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import JSZip from "jszip";
import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyTrainingSubmission, isAudioR2Key } from "@/lib/neyora/export/classify";
import { loadExcludedUserIds } from "@/lib/neyora/export/exclusions";
import { NdjsonGzipPartWriter } from "@/lib/neyora/export/part-writer";
import { currentExportPeriodLabel, exportPackageExpiresAt } from "@/lib/neyora/export/retention";
import type { ExportBuildState, ExportManifest, ManifestPart } from "@/lib/neyora/export/types";
import { NEYORA_EXPORT_BUILD_BATCH_ROWS } from "@/lib/neyora/telemetry/constants";
import { getR2TelemetryObjectBytes, putR2TelemetryObject } from "@/lib/r2-presign";

type PackageRow = {
  id: string;
  period_label: string;
  cutoff_from: string;
  cutoff_to: string;
  r2_prefix: string;
  manifest: ExportManifest;
  build_state: ExportBuildState;
};

type SubmissionRow = {
  id: string;
  user_id: string;
  email: string;
  model_target: string;
  r2_key: string;
  content_type: string;
  status: string;
  sha256: string | null;
  size_bytes: number | null;
  sample_count: number | null;
  app_version: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  completed_at: string | null;
};

function defaultBuildState(): ExportBuildState {
  return {
    phase: "ndjson",
    submission_offset: 0,
    correction_offset: 0,
    client_error_offset: 0,
    open_parts: {},
    audio_keys: [],
  };
}

function createWriters(
  pkg: PackageRow,
  parts: ManifestPart[],
  recordCounts: Record<string, number>,
) {
  const map = new Map<string, NdjsonGzipPartWriter>();
  return {
    get(type: string) {
      let w = map.get(type);
      if (!w) {
        const open = pkg.build_state.open_parts[type];
        const startIndex = open?.part_index ?? 1;
        w = new NdjsonGzipPartWriter(type, pkg.r2_prefix, startIndex, parts, recordCounts);
        map.set(type, w);
      }
      return w;
    },
    async flushAll() {
      for (const w of Array.from(map.values())) {
        await w.flushOpenPart();
      }
    },
  };
}

export async function ensureMonthlyExportPackage(
  client: SupabaseClient,
  cutoffTo: Date,
): Promise<PackageRow | null> {
  const periodLabel = currentExportPeriodLabel(cutoffTo);
  const { data: existing } = await client
    .from("neyora_export_packages")
    .select("id, period_label, cutoff_from, cutoff_to, r2_prefix, manifest, build_state, status")
    .eq("period_label", periodLabel)
    .maybeSingle();

  if (existing && (existing as { status: string }).status !== "failed") {
    return existing as PackageRow;
  }

  const { data: prev } = await client
    .from("neyora_export_packages")
    .select("cutoff_to")
    .eq("status", "ready")
    .order("cutoff_to", { ascending: false })
    .limit(1)
    .maybeSingle();

  const cutoffFrom = prev?.cutoff_to
    ? new Date(prev.cutoff_to as string)
    : new Date(0);
  const r2Prefix = `export-packages/${periodLabel}/`;
  const createdAt = new Date();
  const manifest: ExportManifest = {
    version: 1,
    period_label: periodLabel,
    cutoff_from: cutoffFrom.toISOString(),
    cutoff_to: cutoffTo.toISOString(),
    built_at: null,
    record_counts: {},
    parts: [],
    exclusions: { deletion_request_user_ids: 0 },
  };

  const insertPayload = {
    period_label: periodLabel,
    cutoff_from: cutoffFrom.toISOString(),
    cutoff_to: cutoffTo.toISOString(),
    status: "building",
    manifest,
    build_state: defaultBuildState(),
    r2_prefix: r2Prefix,
    expires_at: exportPackageExpiresAt(createdAt).toISOString(),
  };

  if (existing && (existing as { status: string }).status === "failed") {
    const { data, error } = await client
      .from("neyora_export_packages")
      .update({ ...insertPayload, error: null })
      .eq("id", (existing as { id: string }).id)
      .select("id, period_label, cutoff_from, cutoff_to, r2_prefix, manifest, build_state")
      .single();
    if (error || !data) return null;
    return data as PackageRow;
  }

  const { data, error } = await client
    .from("neyora_export_packages")
    .insert(insertPayload)
    .select("id, period_label, cutoff_from, cutoff_to, r2_prefix, manifest, build_state")
    .single();
  if (error || !data) return null;
  return data as PackageRow;
}

export async function advanceExportBuild(
  client: SupabaseClient,
  packageId: string,
): Promise<{ done: boolean; package_id: string }> {
  const { data: row, error } = await client
    .from("neyora_export_packages")
    .select("id, period_label, cutoff_from, cutoff_to, r2_prefix, manifest, build_state, status")
    .eq("id", packageId)
    .maybeSingle();
  if (error || !row) throw new Error(error?.message ?? "package not found");
  const pkg = row as PackageRow & { status: string };
  if (pkg.status === "ready" || pkg.status === "deleted") return { done: true, package_id: packageId };

  const excluded = await loadExcludedUserIds(client);
  const manifest: ExportManifest = {
    ...pkg.manifest,
    parts: [...(pkg.manifest?.parts ?? [])],
    record_counts: { ...(pkg.manifest?.record_counts ?? {}) },
  };
  const buildState: ExportBuildState = { ...defaultBuildState(), ...(pkg.build_state as ExportBuildState) };
  buildState.open_parts ??= {};
  buildState.audio_keys ??= [];
  buildState.correction_offset ??= 0;
  if (
    !buildState.corrections_complete &&
    (buildState.phase === "audio" || buildState.phase === "manifest")
  ) {
    buildState.phase = "corrections";
  }

  manifest.exclusions.deletion_request_user_ids = excluded.size;
  const parts = manifest.parts;
  const recordCounts = manifest.record_counts;
  const writers = createWriters(pkg, parts, recordCounts);

  if (buildState.phase === "ndjson") {
    const { data: submissions } = await client
      .from("neyora_training_submissions")
      .select(
        "id, user_id, email, model_target, r2_key, content_type, status, sha256, size_bytes, sample_count, app_version, metadata, created_at, completed_at",
      )
      .gte("created_at", pkg.cutoff_from)
      .lte("created_at", pkg.cutoff_to)
      .order("created_at", { ascending: true })
      .range(buildState.submission_offset, buildState.submission_offset + NEYORA_EXPORT_BUILD_BATCH_ROWS - 1);

    const batch = (submissions ?? []) as SubmissionRow[];
    for (const sub of batch) {
      if (excluded.has(sub.user_id)) continue;
      if (sub.status === "erasure_requested" || sub.status === "erased") continue;

      const recordType = classifyTrainingSubmission(sub);
      const baseRecord = {
        submission_id: sub.id,
        user_id: sub.user_id,
        email: sub.email,
        model_target: sub.model_target,
        r2_key: sub.r2_key,
        content_type: sub.content_type,
        status: sub.status,
        sha256: sub.sha256,
        size_bytes: sub.size_bytes,
        sample_count: sub.sample_count,
        app_version: sub.app_version,
        metadata: sub.metadata,
        created_at: sub.created_at,
        completed_at: sub.completed_at,
      };

      if (isAudioR2Key(sub.model_target) && sub.r2_key) {
        buildState.audio_keys.push(sub.r2_key);
      }

      const objectBytes = await getR2TelemetryObjectBytes(sub.r2_key);
      if (objectBytes) {
        let rawBytes = objectBytes;
        if (objectBytes[0] === 0x1f && objectBytes[1] === 0x8b) {
          try {
            rawBytes = gunzipSync(Buffer.from(objectBytes));
          } catch {
            rawBytes = objectBytes;
          }
        }
        const text = Buffer.from(rawBytes).toString("utf8");
        for (const line of text.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed) as Record<string, unknown>;
            await writers.get(recordType).appendLine({
              record_type: recordType,
              submission_id: sub.id,
              exported_at: new Date().toISOString(),
              payload: parsed,
            });
          } catch {
            await writers.get(recordType).appendLine({
              record_type: recordType,
              submission_id: sub.id,
              exported_at: new Date().toISOString(),
              payload_raw: trimmed.slice(0, 500_000),
            });
          }
        }
      } else {
        await writers.get(recordType).appendLine({
          record_type: recordType,
          ...baseRecord,
          r2_missing: true,
        });
      }
    }

    buildState.submission_offset += batch.length;
    if (batch.length < NEYORA_EXPORT_BUILD_BATCH_ROWS) {
      buildState.phase = "corrections";
    }
  }

  if (buildState.phase === "corrections") {
    const { data: corrections, error: correctionsError } = await client
      .from("neyora_corrections")
      .select(
        "id, account_id, install_id, created_at, field, agent_value, user_value, bar_start, bar_end, request_text, context, consent_basis, license_mode, app_version, model_version, turn_id, midi_r2_key",
      )
      .gte("created_at", pkg.cutoff_from)
      .lte("created_at", pkg.cutoff_to)
      .order("created_at", { ascending: true })
      .range(buildState.correction_offset, buildState.correction_offset + NEYORA_EXPORT_BUILD_BATCH_ROWS - 1);

    if (correctionsError) {
      throw new Error(correctionsError.message);
    }

    const correctionBatch = corrections ?? [];
    for (const row of correctionBatch) {
      const userId = (row as { account_id: string }).account_id;
      if (excluded.has(userId)) continue;
      const record = { ...(row as Record<string, unknown>) };
      const midiKey = (row as { midi_r2_key?: string | null }).midi_r2_key?.trim();
      if (midiKey) {
        try {
          const midiBytes = await getR2TelemetryObjectBytes(midiKey);
          if (midiBytes) {
            try {
              record.midi = JSON.parse(Buffer.from(midiBytes).toString("utf8")) as unknown;
            } catch {
              record.midi_unavailable = true;
            }
          } else {
            record.midi_unavailable = true;
          }
        } catch {
          record.midi_unavailable = true;
        }
      }
      await writers.get("correction.v1").appendLine({
        record_type: "correction.v1",
        exported_at: new Date().toISOString(),
        ...record,
      });
    }
    buildState.correction_offset += correctionBatch.length;
    if (correctionBatch.length < NEYORA_EXPORT_BUILD_BATCH_ROWS) {
      buildState.corrections_complete = true;
      buildState.phase = "audio";
    }
  }

  if (buildState.phase === "audio") {
    await writers.flushAll();
    buildState.phase = "manifest";
  }

  if (buildState.phase === "manifest") {
    await writers.flushAll();

    const { data: errors } = await client
      .from("neyora_client_errors")
      .select("id, user_id, email, app_version, os, error_code, message, details, created_at")
      .gte("created_at", pkg.cutoff_from)
      .lte("created_at", pkg.cutoff_to)
      .order("created_at", { ascending: true })
      .range(buildState.client_error_offset, buildState.client_error_offset + NEYORA_EXPORT_BUILD_BATCH_ROWS - 1);

    const errorBatch = errors ?? [];
    for (const err of errorBatch) {
      const userId = (err as { user_id?: string | null }).user_id;
      if (userId && excluded.has(userId)) continue;
      await writers.get("client_error.v1").appendLine({
        record_type: "client_error.v1",
        ...(err as Record<string, unknown>),
        exported_at: new Date().toISOString(),
      });
    }
    buildState.client_error_offset += errorBatch.length;

    if (errorBatch.length >= NEYORA_EXPORT_BUILD_BATCH_ROWS) {
      await client
        .from("neyora_export_packages")
        .update({ manifest, build_state: buildState })
        .eq("id", packageId);
      return { done: false, package_id: packageId };
    }

    await writers.flushAll();

    if (buildState.audio_keys.length > 0) {
      const zip = new JSZip();
      let fileCount = 0;
      for (const key of buildState.audio_keys.slice(0, 50)) {
        const bytes = await getR2TelemetryObjectBytes(key);
        if (!bytes) continue;
        const name = key.split("/").pop() ?? `audio-${fileCount}`;
        zip.file(name, bytes);
        fileCount += 1;
      }
      const zipBytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
      const sha256 = createHash("sha256").update(zipBytes).digest("hex");
      const audioFilename = "audio.part-001.zip";
      const audioKey = `${pkg.r2_prefix}${audioFilename}`;
      await putR2TelemetryObject({
        objectKey: audioKey,
        body: zipBytes,
        contentType: "application/zip",
      });
      manifest.audio_zip = {
        key: audioKey,
        filename: audioFilename,
        byte_size: zipBytes.byteLength,
        sha256,
        file_count: fileCount,
      };
    }

    manifest.built_at = new Date().toISOString();
    manifest.parts = parts;

    await putR2TelemetryObject({
      objectKey: `${pkg.r2_prefix}manifest.json`,
      body: JSON.stringify(manifest, null, 2),
      contentType: "application/json",
    });

    await client
      .from("neyora_export_packages")
      .update({
        status: "ready",
        manifest,
        build_state: { ...buildState, phase: "done" },
        error: null,
      })
      .eq("id", packageId);

    return { done: true, package_id: packageId };
  }

  await client
    .from("neyora_export_packages")
    .update({ manifest, build_state: buildState })
    .eq("id", packageId);

  return { done: false, package_id: packageId };
}

export async function runMonthlyExportCron(client: SupabaseClient): Promise<{
  package_id: string | null;
  done: boolean;
}> {
  const cutoffTo = new Date();
  cutoffTo.setUTCSeconds(0, 0);
  const pkg = await ensureMonthlyExportPackage(client, cutoffTo);
  if (!pkg) return { package_id: null, done: false };
  const result = await advanceExportBuild(client, pkg.id);
  return { package_id: result.package_id, done: result.done };
}
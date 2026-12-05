import { requireSiteAdmin } from "@/lib/admin/guard";
import { NEYORA_EXPORT_DOWNLOAD_PRESIGN_SECONDS } from "@/lib/neyora/telemetry/constants";
import type { ExportManifest } from "@/lib/neyora/export/types";
import { jsonResponse } from "@/lib/licensing/http";
import { artifactDownloadFilename, presignR2TelemetryGetUrl } from "@/lib/r2-presign";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const { id } = await context.params;
  if (!id?.trim()) return jsonResponse({ error: "Missing package id." }, 400);

  const { data: row, error } = await client
    .from("neyora_export_packages")
    .select("id, status, manifest, r2_prefix")
    .eq("id", id)
    .maybeSingle();

  if (error) return jsonResponse({ error: error.message }, 500);
  if (!row) return jsonResponse({ error: "Package not found." }, 404);
  if (row.status !== "ready") {
    return jsonResponse({ error: "Package is not ready for download." }, 409);
  }

  const manifest = row.manifest as ExportManifest;
  const expiresSeconds = NEYORA_EXPORT_DOWNLOAD_PRESIGN_SECONDS;
  const expiresAt = new Date(Date.now() + expiresSeconds * 1000).toISOString();

  const parts: { key: string; filename: string; url: string; byte_size: number; sha256: string }[] = [];

  const manifestKey = `${row.r2_prefix}manifest.json`;
  const manifestFilename = artifactDownloadFilename(manifestKey);
  const manifestUrl = await presignR2TelemetryGetUrl(
    manifestKey,
    expiresSeconds,
    process.env,
    `attachment; filename="${manifestFilename.replaceAll('"', "")}"`,
  );
  if (!manifestUrl) return jsonResponse({ error: "Object storage is not configured." }, 503);

  for (const part of manifest.parts ?? []) {
    const filename = part.filename || artifactDownloadFilename(part.key);
    const url = await presignR2TelemetryGetUrl(
      part.key,
      expiresSeconds,
      process.env,
      `attachment; filename="${filename.replaceAll('"', "")}"`,
    );
    if (!url) return jsonResponse({ error: "Could not sign part URL." }, 503);
    parts.push({
      key: part.key,
      filename,
      url,
      byte_size: part.byte_size,
      sha256: part.sha256,
    });
  }

  let audio: { key: string; filename: string; url: string; byte_size: number; sha256: string } | null = null;
  if (manifest.audio_zip?.key) {
    const filename = manifest.audio_zip.filename;
    const url = await presignR2TelemetryGetUrl(
      manifest.audio_zip.key,
      expiresSeconds,
      process.env,
      `attachment; filename="${filename.replaceAll('"', "")}"`,
    );
    if (url) {
      audio = {
        key: manifest.audio_zip.key,
        filename,
        url,
        byte_size: manifest.audio_zip.byte_size,
        sha256: manifest.audio_zip.sha256,
      };
    }
  }

  await client
    .from("neyora_export_packages")
    .update({ downloaded_at: new Date().toISOString() })
    .eq("id", id);

  return jsonResponse({
    manifest: { key: manifestKey, filename: manifestFilename, url: manifestUrl },
    parts,
    audio,
    expires_at: expiresAt,
    record_counts: manifest.record_counts ?? {},
  });
}
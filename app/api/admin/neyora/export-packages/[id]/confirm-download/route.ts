import { requireSiteAdmin } from "@/lib/admin/guard";
import type { ExportManifest } from "@/lib/neyora/export/types";
import { jsonResponse } from "@/lib/licensing/http";
import { deleteR2TelemetryObject } from "@/lib/r2-presign";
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
    .select("id, status, r2_prefix, manifest")
    .eq("id", id)
    .maybeSingle();

  if (error) return jsonResponse({ error: error.message }, 500);
  if (!row) return jsonResponse({ error: "Package not found." }, 404);
  if (row.status !== "ready") {
    return jsonResponse({ error: "Only ready packages can be confirmed." }, 409);
  }

  const manifest = row.manifest as ExportManifest;
  const keys = new Set<string>();
  keys.add(`${row.r2_prefix}manifest.json`);
  for (const part of manifest.parts ?? []) {
    if (part.key) keys.add(part.key);
  }
  if (manifest.audio_zip?.key) keys.add(manifest.audio_zip.key);

  let deleted = 0;
  for (const key of Array.from(keys)) {
    try {
      await deleteR2TelemetryObject(key);
      deleted += 1;
    } catch {
      // best effort
    }
  }

  const now = new Date().toISOString();
  await client
    .from("neyora_export_packages")
    .update({
      download_confirmed_at: now,
      downloaded_at: now,
      status: "deleted",
      deleted_at: now,
    })
    .eq("id", id);

  return jsonResponse({ ok: true, objects_deleted: deleted });
}
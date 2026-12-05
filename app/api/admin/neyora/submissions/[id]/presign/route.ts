import { requireSiteAdmin } from "@/lib/admin/guard";
import { jsonResponse } from "@/lib/licensing/http";
import { classifyNeyoraSubmissionMedia } from "@/lib/neyora/admin-media";
import { artifactDownloadFilename, presignR2TelemetryGetUrl, TELEMETRY_DOWNLOAD_PRESIGN_SECONDS } from "@/lib/r2-presign";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const { id } = await context.params;
  if (!id?.trim()) return jsonResponse({ error: "Missing submission id." }, 400);

  const { data: row, error } = await client
    .from("neyora_training_submissions")
    .select("id, r2_key, content_type")
    .eq("id", id)
    .maybeSingle();

  if (error) return jsonResponse({ error: error.message }, 500);
  if (!row) return jsonResponse({ error: "Submission not found." }, 404);

  if (!classifyNeyoraSubmissionMedia(row)) {
    return jsonResponse({ error: "Submission is not an audio or MIDI object." }, 400);
  }

  const filename = artifactDownloadFilename(row.r2_key);
  const disposition = `inline; filename="${filename.replaceAll('"', "")}"`;
  const url = await presignR2TelemetryGetUrl(
    row.r2_key,
    TELEMETRY_DOWNLOAD_PRESIGN_SECONDS,
    process.env,
    disposition,
  );
  if (!url) return jsonResponse({ error: "Object storage is not configured." }, 503);

  const expiresAt = new Date(Date.now() + TELEMETRY_DOWNLOAD_PRESIGN_SECONDS * 1000).toISOString();

  return jsonResponse({
    url,
    expires_at: expiresAt,
    content_type: row.content_type,
  });
}
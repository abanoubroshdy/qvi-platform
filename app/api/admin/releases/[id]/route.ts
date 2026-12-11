import { sanitizeReleaseRow } from "@/lib/admin/release-public";
import { requireSiteAdmin } from "@/lib/admin/guard";
import { jsonResponse } from "@/lib/licensing/http";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { isValidReleaseVersion } from "@/lib/licensing/version";
import { resetPublishedBlobAllowlistCache } from "@/lib/neyora/releases/blob-allowlist";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  let body: {
    version?: string;
    channel?: string;
    storagePath?: string;
    sha256?: string;
    releaseNotes?: string | null;
    minLicense?: string | null;
    isPublished?: boolean;
    fileSize?: number | null;
    mandatory?: boolean;
    minOsVersion?: string | null;
    minFromVersion?: string | null;
    manifestKey?: string | null;
    updateStoragePath?: string | null;
    updateSha256?: string | null;
    updateFileSize?: number | null;
    manifestBlobSha256s?: string[] | null;
  };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid body" }, 400);
  }

  const channel = body.channel?.trim();
  if (channel && !["evaluation", "stable", "beta"].includes(channel)) {
    return jsonResponse({ error: "Invalid channel." }, 400);
  }

  const patch: Record<string, unknown> = {};
  if (body.version !== undefined) {
    const version = body.version.trim();
    if (!isValidReleaseVersion(version)) return jsonResponse({ error: "Invalid SemVer version." }, 400);
    patch.version = version;
  }
  if (channel) patch.channel = channel;
  if (body.storagePath !== undefined) patch.storage_path = body.storagePath.trim();
  if (body.sha256 !== undefined) patch.sha256 = body.sha256.trim();
  if (body.releaseNotes !== undefined) patch.release_notes = body.releaseNotes;
  if (body.minLicense !== undefined) patch.min_license = body.minLicense;
  if (body.isPublished !== undefined) patch.is_published = body.isPublished;
  if (body.fileSize !== undefined) {
    patch.file_size =
      body.fileSize === null
        ? null
        : Number.isFinite(body.fileSize)
          ? Math.max(0, Math.trunc(body.fileSize))
          : null;
  }
  if (body.mandatory !== undefined) patch.mandatory = body.mandatory;
  if (body.minOsVersion !== undefined) patch.min_os_version = body.minOsVersion?.trim() || null;
  if (body.minFromVersion !== undefined) patch.min_from_version = body.minFromVersion?.trim() || null;
  if (body.manifestKey !== undefined) patch.manifest_key = body.manifestKey?.trim() || null;
  if (body.updateStoragePath !== undefined) patch.update_storage_path = body.updateStoragePath?.trim() || null;
  if (body.updateSha256 !== undefined) patch.update_sha256 = body.updateSha256?.trim() || null;
  if (body.updateFileSize !== undefined) {
    patch.update_file_size =
      body.updateFileSize === null
        ? null
        : Number.isFinite(body.updateFileSize)
          ? Math.max(0, Math.trunc(body.updateFileSize))
          : null;
  }
  if (body.manifestBlobSha256s !== undefined) {
    patch.manifest_blob_sha256s = Array.isArray(body.manifestBlobSha256s)
      ? body.manifestBlobSha256s
          .map((h) => (typeof h === "string" ? h.trim().toLowerCase() : ""))
          .filter((h) => /^[a-f0-9]{64}$/.test(h))
      : [];
  }

  if (Object.keys(patch).length === 0) {
    return jsonResponse({ error: "No fields to update." }, 400);
  }

  const { id } = await context.params;
  const { data, error } = await client
    .from("license_releases")
    .update(patch)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) return jsonResponse({ error: error.message }, 400);
  if (!data) return jsonResponse({ error: "Release not found." }, 404);
  resetPublishedBlobAllowlistCache();
  return jsonResponse({ release: sanitizeReleaseRow(data) });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const { id } = await context.params;
  const { data, error } = await client.from("license_releases").delete().eq("id", id).select("id").maybeSingle();
  if (error) return jsonResponse({ error: error.message }, 400);
  if (!data) return jsonResponse({ error: "Release not found." }, 404);
  return jsonResponse({ ok: true });
}
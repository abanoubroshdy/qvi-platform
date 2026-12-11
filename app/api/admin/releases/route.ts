import { sanitizeReleaseRow, sanitizeReleaseRows } from "@/lib/admin/release-public";
import { jsonResponse } from "@/lib/licensing/http";
import { requireSiteAdmin } from "@/lib/admin/guard";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { isProductCode } from "@/lib/licensing/products";
import { isValidReleaseVersion } from "@/lib/licensing/version";
import { resetPublishedBlobAllowlistCache } from "@/lib/neyora/releases/blob-allowlist";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const url = new URL(request.url);
  const product = url.searchParams.get("product")?.trim();

  let query = client.from("license_releases").select("*").order("created_at", { ascending: false }).limit(100);
  if (product) query = query.eq("product_code", product);

  const { data, error } = await query;
  if (error) return jsonResponse({ error: error.message }, 500);
  return jsonResponse({ releases: sanitizeReleaseRows(data ?? []) });
}

export async function POST(request: Request) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  let body: {
    productCode?: string;
    version?: string;
    channel?: string;
    storagePath?: string;
    sha256?: string;
    releaseNotes?: string;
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

  const productCode = body.productCode?.trim() ?? "";
  if (!isProductCode(productCode)) return jsonResponse({ error: "Invalid product." }, 400);

  const version = body.version?.trim() ?? "";
  if (!isValidReleaseVersion(version)) {
    return jsonResponse({ error: "Invalid SemVer version." }, 400);
  }

  const channel = body.channel?.trim() ?? "stable";
  if (!["evaluation", "stable", "beta"].includes(channel)) {
    return jsonResponse({ error: "Invalid channel." }, 400);
  }

  const fileSize =
    body.fileSize === null || body.fileSize === undefined
      ? null
      : Number.isFinite(body.fileSize)
        ? Math.max(0, Math.trunc(body.fileSize))
        : null;

  const { data, error } = await client
    .from("license_releases")
    .insert({
      product_code: productCode,
      version,
      channel,
      storage_path: body.storagePath?.trim(),
      sha256: body.sha256?.trim(),
      release_notes: body.releaseNotes ?? null,
      min_license: body.minLicense ?? null,
      is_published: body.isPublished ?? true,
      file_size: fileSize,
      mandatory: body.mandatory ?? false,
      min_os_version: body.minOsVersion?.trim() || null,
      min_from_version: body.minFromVersion?.trim() || null,
      manifest_key: body.manifestKey?.trim() || null,
      update_storage_path: body.updateStoragePath?.trim() || null,
      update_sha256: body.updateSha256?.trim() || null,
      update_file_size:
        body.updateFileSize === null || body.updateFileSize === undefined
          ? null
          : Number.isFinite(body.updateFileSize)
            ? Math.max(0, Math.trunc(body.updateFileSize))
            : null,
      manifest_blob_sha256s: Array.isArray(body.manifestBlobSha256s)
        ? body.manifestBlobSha256s
            .map((h) => (typeof h === "string" ? h.trim().toLowerCase() : ""))
            .filter((h) => /^[a-f0-9]{64}$/.test(h))
        : [],
    })
    .select("*")
    .single();

  if (error) return jsonResponse({ error: error.message }, 400);
  resetPublishedBlobAllowlistCache();
  return jsonResponse({ release: sanitizeReleaseRow(data) });
}
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { resolveUpdateProductParam } from "@/lib/licensing/product-alias";
import { jsonResponse } from "@/lib/licensing/http";
import { checkLicenseRateLimit, rateLimitKey } from "@/lib/licensing/rate-limit";
import { clientIp } from "@/lib/licensing/http";
import { authorizeUpdateBearer, parseRequestUpdateChannel } from "@/lib/licensing/update-bearer";
import {
  fetchPublishedReleaseByVersion,
  fetchPublishedReleasesForChannel,
  pickLatestPublishedRelease,
} from "@/lib/licensing/release-query";
import { neyoraReleaseManifestKey } from "@/lib/neyora/releases/r2-paths";
import { getR2DownloadObjectBytes } from "@/lib/r2-presign";
import type { LicenseReleaseRow } from "@/lib/licensing/types";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

function manifestObjectKey(release: LicenseReleaseRow): string {
  const custom = release.manifest_key?.trim();
  if (custom) return custom;
  return neyoraReleaseManifestKey(release.version);
}

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (!checkLicenseRateLimit(rateLimitKey(ip, "updates-manifest"))) {
    return jsonResponse({ error: "Too many requests." }, 429);
  }

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ error: "Updates service is not configured." }, 503);
  }

  const url = new URL(request.url);
  const product = url.searchParams.get("product")?.trim() ?? "";
  const productCode = resolveUpdateProductParam(product);
  if (!productCode) {
    return jsonResponse({ error: "Unknown product." }, 400);
  }

  const channelInput = parseRequestUpdateChannel(url.searchParams.get("channel"), productCode);
  if (channelInput === "invalid") {
    return jsonResponse({ error: "Invalid channel." }, 400);
  }

  const authz = await authorizeUpdateBearer(client, request, productCode, channelInput);
  if (!authz.ok) {
    return jsonResponse({ error: authz.error }, authz.status);
  }

  const targetVersion = url.searchParams.get("target")?.trim();
  let release: LicenseReleaseRow | null = null;
  if (targetVersion) {
    release = await fetchPublishedReleaseByVersion(client, productCode, authz.channel, targetVersion);
  } else {
    const published = await fetchPublishedReleasesForChannel(client, productCode, authz.channel);
    release = pickLatestPublishedRelease(published) as LicenseReleaseRow | null;
  }

  if (!release) {
    return new Response(JSON.stringify({ error: "Release not found." }), {
      status: 404,
      headers: {
        "content-type": "application/json",
        "cache-control": "private, no-store",
      },
    });
  }

  const objectKey = manifestObjectKey(release);
  const bytes = await getR2DownloadObjectBytes(objectKey);
  if (!bytes) {
    return new Response(JSON.stringify({ error: "Manifest not found." }), {
      status: 404,
      headers: {
        "content-type": "application/json",
        "cache-control": "private, no-store",
      },
    });
  }

  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
  });
}
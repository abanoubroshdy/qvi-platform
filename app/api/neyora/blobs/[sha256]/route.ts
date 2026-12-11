import { NextResponse } from "next/server";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { clientIp } from "@/lib/licensing/http";
import { checkLicenseRateLimit, checkUserRateLimit, rateLimitKey } from "@/lib/licensing/rate-limit";
import { PRODUCT_CODES } from "@/lib/licensing/products";
import { authorizeCloudUpdatesBearer } from "@/lib/licensing/update-bearer";
import { resolveVerifiedLicenseBearer } from "@/lib/licensing/token-access";
import { readLicenseBearer } from "@/lib/neyora/telemetry/auth";
import { isSha256InPublishedManifest } from "@/lib/neyora/releases/blob-allowlist";
import { neyoraModelBlobKey } from "@/lib/neyora/releases/r2-paths";
import { NEYORA_BLOB_PRESIGN_SECONDS, presignR2GetUrl } from "@/lib/r2-presign";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const SHA256_RE = /^[a-f0-9]{64}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ sha256: string }> },
) {
  const ip = clientIp(request);
  if (!checkLicenseRateLimit(rateLimitKey(ip, "neyora-blobs"))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }

  const client = createServiceSupabaseClient();
  if (!client) {
    return NextResponse.json({ error: "Service is not configured." }, { status: 503 });
  }

  const authz = await authorizeCloudUpdatesBearer(client, request, PRODUCT_CODES.neyoraPro);
  if (!authz.ok) {
    return NextResponse.json({ error: authz.error }, { status: authz.status });
  }

  const bearer = readLicenseBearer(request) ?? "";
  const licenseContext = await resolveVerifiedLicenseBearer(client, bearer, PRODUCT_CODES.neyoraPro);
  const userKey = licenseContext?.license.user_id ?? ip;
  if (!checkUserRateLimit(`neyora-blobs:${userKey}`)) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }

  const { sha256: rawParam } = await context.params;
  const sha256 = rawParam.trim().toLowerCase();
  if (!SHA256_RE.test(sha256)) {
    return NextResponse.json({ error: "Invalid sha256." }, { status: 400 });
  }

  const allowed = await isSha256InPublishedManifest(client, sha256);
  if (!allowed) {
    return NextResponse.json({ error: "Blob not found." }, { status: 404 });
  }

  const objectKey = neyoraModelBlobKey(sha256);
  if (!objectKey) {
    return NextResponse.json({ error: "Invalid sha256." }, { status: 400 });
  }

  const signed = await presignR2GetUrl(objectKey, NEYORA_BLOB_PRESIGN_SECONDS);
  if (!signed) {
    return NextResponse.json({ error: "Storage is not configured." }, { status: 503 });
  }

  const response = NextResponse.redirect(signed, 302);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import {
  checkProductUpdate,
  defaultUpdateChannel,
  paidUpdateChannelRequiresBearer,
  parseUpdateChannel,
} from "@/lib/licensing/updates";
import { resolveUpdateProductParam } from "@/lib/licensing/product-alias";
import { clientIp, jsonResponse } from "@/lib/licensing/http";
import { checkLicenseRateLimit, rateLimitKey } from "@/lib/licensing/rate-limit";
import { licenseHasCloudUpdates, resolveVerifiedLicenseBearer } from "@/lib/licensing/token-access";
import { verifyLicenseToken } from "@/lib/licensing/jwt";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(request: Request) {
  const ip = clientIp(request);
  if (!checkLicenseRateLimit(rateLimitKey(ip, "updates"))) {
    return jsonResponse({ updateAvailable: false, error: "Too many requests." }, 429);
  }

  const client = createServiceSupabaseClient();
  if (!client) {
    return jsonResponse({ updateAvailable: false, error: "Updates service is not configured." }, 503);
  }

  const url = new URL(request.url);
  const product = url.searchParams.get("product")?.trim() ?? "";
  const version = url.searchParams.get("version")?.trim() ?? "0.0.0";

  const productCode = resolveUpdateProductParam(product);
  if (!productCode) {
    return jsonResponse({ updateAvailable: false, error: "Unknown product." }, 400);
  }

  const channelParam = parseUpdateChannel(url.searchParams.get("channel"));
  if (url.searchParams.get("channel")?.trim() && !channelParam) {
    return jsonResponse({ updateAvailable: false, error: "Invalid channel." }, 400);
  }
  const channel = channelParam ?? defaultUpdateChannel(productCode);

  let allowPaidChannel = false;
  const auth = request.headers.get("authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";

  if (paidUpdateChannelRequiresBearer(productCode, channel)) {
    if (!bearer) {
      return jsonResponse({ updateAvailable: false, error: "Authorization required." }, 401);
    }
  }

  if (bearer) {
    const verified = verifyLicenseToken(bearer);
    if (!verified.ok || verified.payload.product !== productCode) {
      if (paidUpdateChannelRequiresBearer(productCode, channel)) {
        return jsonResponse({ updateAvailable: false, error: "Invalid license token." }, 401);
      }
    } else {
      const context = await resolveVerifiedLicenseBearer(client, bearer, productCode);
      if (context) {
        allowPaidChannel = licenseHasCloudUpdates(context.entitlements);
      } else if (paidUpdateChannelRequiresBearer(productCode, channel)) {
        return jsonResponse({ updateAvailable: false, error: "Invalid license token." }, 401);
      }
    }
  }

  if (paidUpdateChannelRequiresBearer(productCode, channel) && !allowPaidChannel) {
    return jsonResponse({ updateAvailable: false, error: "Updates are not available for this license state." }, 403);
  }

  const response = await checkProductUpdate(client, {
    productCode,
    currentVersion: version,
    channel,
    allowPaidChannel,
  });

  return jsonResponse(response, 200);
}
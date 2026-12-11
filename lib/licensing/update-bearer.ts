import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductCode } from "@/lib/licensing/products";
import { licenseHasCloudUpdates, resolveVerifiedLicenseBearer } from "@/lib/licensing/token-access";
import { verifyLicenseToken } from "@/lib/licensing/jwt";
import {
  defaultUpdateChannel,
  paidUpdateChannelRequiresBearer,
  parseUpdateChannel,
  type UpdateChannel,
} from "@/lib/licensing/updates";

export type UpdateBearerResult =
  | { ok: true; allowPaidChannel: boolean; channel: UpdateChannel }
  | { ok: false; status: number; error: string };

export async function authorizeUpdateBearer(
  client: SupabaseClient,
  request: Request,
  productCode: ProductCode,
  channelParam: UpdateChannel | null,
): Promise<UpdateBearerResult> {
  const channel = channelParam ?? defaultUpdateChannel(productCode);
  const auth = request.headers.get("authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";

  if (paidUpdateChannelRequiresBearer(productCode, channel) && !bearer) {
    return { ok: false, status: 401, error: "Authorization required." };
  }

  let allowPaidChannel = false;
  if (bearer) {
    const verified = verifyLicenseToken(bearer);
    if (!verified.ok || verified.payload.product !== productCode) {
      if (paidUpdateChannelRequiresBearer(productCode, channel)) {
        return { ok: false, status: 401, error: "Invalid license token." };
      }
    } else {
      const context = await resolveVerifiedLicenseBearer(client, bearer, productCode);
      if (context) {
        allowPaidChannel = licenseHasCloudUpdates(context.entitlements);
      } else if (paidUpdateChannelRequiresBearer(productCode, channel)) {
        return { ok: false, status: 401, error: "Invalid license token." };
      }
    }
  }

  if (paidUpdateChannelRequiresBearer(productCode, channel) && !allowPaidChannel) {
    return { ok: false, status: 403, error: "Updates are not available for this license state." };
  }

  return { ok: true, allowPaidChannel, channel };
}

export async function authorizeCloudUpdatesBearer(
  client: SupabaseClient,
  request: Request,
  productCode: ProductCode,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const auth = request.headers.get("authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!bearer) {
    return { ok: false, status: 401, error: "Authorization required." };
  }
  const verified = verifyLicenseToken(bearer);
  if (!verified.ok || verified.payload.product !== productCode) {
    return { ok: false, status: 401, error: "Invalid license token." };
  }
  const context = await resolveVerifiedLicenseBearer(client, bearer, productCode);
  if (!context) {
    return { ok: false, status: 401, error: "Invalid license token." };
  }
  if (!licenseHasCloudUpdates(context.entitlements)) {
    return { ok: false, status: 403, error: "Updates are not available for this license state." };
  }
  return { ok: true };
}

export function parseRequestUpdateChannel(
  value: string | null,
  productCode: ProductCode,
): UpdateChannel | null | "invalid" {
  const parsed = parseUpdateChannel(value);
  if (value?.trim() && !parsed) return "invalid";
  return parsed ?? defaultUpdateChannel(productCode);
}
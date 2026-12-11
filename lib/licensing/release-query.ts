import type { SupabaseClient } from "@supabase/supabase-js";
import type { LicenseReleaseRow } from "@/lib/licensing/types";
import { compareVersions, isValidReleaseVersion } from "@/lib/licensing/version";

export function pickLatestPublishedRelease(
  rows: Pick<LicenseReleaseRow, "version" | "created_at">[],
): (typeof rows)[number] | null {
  let best: (typeof rows)[number] | null = null;
  for (const row of rows) {
    if (!isValidReleaseVersion(row.version)) continue;
    if (!best) {
      best = row;
      continue;
    }
    const cmp = compareVersions(row.version, best.version);
    if (cmp > 0) best = row;
    else if (cmp === 0) {
      const rowAt = Date.parse(row.created_at ?? "") || 0;
      const bestAt = Date.parse(best.created_at ?? "") || 0;
      if (rowAt > bestAt) best = row;
    }
  }
  return best;
}

export async function fetchPublishedReleasesForChannel(
  client: SupabaseClient,
  productCode: string,
  channel: string,
): Promise<LicenseReleaseRow[]> {
  const rows: LicenseReleaseRow[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("license_releases")
      .select("*")
      .eq("product_code", productCode)
      .eq("channel", channel)
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);

    if (error) {
      console.error("[releases]", error);
      return rows;
    }
    const batch = (data ?? []) as LicenseReleaseRow[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

export async function fetchPublishedReleaseByVersion(
  client: SupabaseClient,
  productCode: string,
  channel: string,
  version: string,
): Promise<LicenseReleaseRow | null> {
  const { data, error } = await client
    .from("license_releases")
    .select("*")
    .eq("product_code", productCode)
    .eq("channel", channel)
    .eq("is_published", true)
    .eq("version", version)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) {
    console.error("[releases]", error);
    return null;
  }
  return (data?.[0] as LicenseReleaseRow | undefined) ?? null;
}
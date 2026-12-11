import type { SupabaseClient } from "@supabase/supabase-js";
import { PRODUCT_CODES } from "@/lib/licensing/products";

type CacheEntry = { sha256s: Set<string>; expiresAt: number };

const CACHE_TTL_MS = 5 * 60_000;
let cache: CacheEntry | null = null;

export function resetPublishedBlobAllowlistCache(): void {
  cache = null;
}

async function loadAllowlist(client: SupabaseClient): Promise<Set<string>> {
  const now = Date.now();
  if (cache && now < cache.expiresAt) return cache.sha256s;

  const { data, error } = await client
    .from("license_releases")
    .select("manifest_blob_sha256s")
    .eq("product_code", PRODUCT_CODES.neyoraPro)
    .eq("is_published", true);

  if (error) {
    console.error("[blob-allowlist]", error);
    throw error;
  }

  const sha256s = new Set<string>();
  for (const row of data ?? []) {
    const list = (row as { manifest_blob_sha256s?: unknown }).manifest_blob_sha256s;
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item !== "string") continue;
      const normalized = item.trim().toLowerCase();
      if (/^[a-f0-9]{64}$/.test(normalized)) sha256s.add(normalized);
    }
  }

  cache = { sha256s, expiresAt: now + CACHE_TTL_MS };
  return sha256s;
}

export async function isSha256InPublishedManifest(
  client: SupabaseClient,
  sha256: string,
): Promise<boolean> {
  const normalized = sha256.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized)) return false;
  try {
    const allowlist = await loadAllowlist(client);
    return allowlist.has(normalized);
  } catch {
    return false;
  }
}
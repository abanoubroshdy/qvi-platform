import type { SupabaseClient } from "@supabase/supabase-js";
import { PRODUCT_CODES } from "@/lib/licensing/products";
import {
  fetchPublishedReleaseByVersion,
  fetchPublishedReleasesForChannel,
  pickLatestPublishedRelease,
} from "@/lib/licensing/release-query";
import type { LicenseReleaseRow } from "@/lib/licensing/types";
import { neyoraFullInstallerKey, neyoraUpdateInstallerKey } from "@/lib/neyora/releases/r2-paths";

export type ArtifactResolveInput =
  | { kind: "query"; product: string; channel: string; version?: string | null }
  | { kind: "id"; id: string };

export type ArtifactResolveResult =
  | { ok: true; release: LicenseReleaseRow; storagePath: string; productCode: string; channel: string }
  | { ok: false; status: number; error: string };

const NEYORA_ID_RE = /^neyora-(?:update-)?(.+)$/i;

export async function resolveArtifactDownload(
  client: SupabaseClient,
  input: ArtifactResolveInput,
): Promise<ArtifactResolveResult> {
  if (input.kind === "id") {
    const match = NEYORA_ID_RE.exec(input.id.trim());
    if (!match) {
      return { ok: false, status: 400, error: "Unknown artifact id." };
    }
    const version = match[1]!;
    const isUpdate = input.id.trim().toLowerCase().startsWith("neyora-update-");
    const productCode = PRODUCT_CODES.neyoraPro;
    const channel = "beta";
    const release = await fetchPublishedReleaseByVersion(client, productCode, channel, version);
    if (!release) {
      const stable = await fetchPublishedReleaseByVersion(client, productCode, "stable", version);
      if (!stable) return { ok: false, status: 404, error: "Release not found." };
      return resolveStorageForRelease(stable, isUpdate, productCode, "stable");
    }
    return resolveStorageForRelease(release, isUpdate, productCode, channel);
  }

  const { product, channel, version } = input;

  if (version) {
    const { data, error } = await client
      .from("license_releases")
      .select("*")
      .eq("product_code", product)
      .eq("channel", channel)
      .eq("is_published", true)
      .eq("version", version)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) {
      console.error("[releases]", error);
      return { ok: false, status: 500, error: "Release lookup failed." };
    }
    const release = data?.[0] as LicenseReleaseRow | undefined;
    if (!release) return { ok: false, status: 404, error: "Release not found." };
    return resolveStorageForRelease(release, false, product, channel);
  }

  const published = await fetchPublishedReleasesForChannel(client, product, channel);
  const latest = pickLatestPublishedRelease(published) as LicenseReleaseRow | null;
  if (!latest) return { ok: false, status: 404, error: "Release not found." };
  return resolveStorageForRelease(latest, false, product, channel);
}

function resolveStorageForRelease(
  release: LicenseReleaseRow,
  updateInstaller: boolean,
  productCode: string,
  channel: string,
): ArtifactResolveResult {
  if (updateInstaller) {
    const path =
      release.update_storage_path?.trim() || neyoraUpdateInstallerKey(release.version);
    const sha = release.update_sha256?.trim();
    if (!sha && !release.update_storage_path) {
      return { ok: false, status: 404, error: "Update package not found." };
    }
    return { ok: true, release, storagePath: path, productCode, channel };
  }
  const path = release.storage_path?.trim() || neyoraFullInstallerKey(release.version);
  return { ok: true, release, storagePath: path, productCode, channel };
}
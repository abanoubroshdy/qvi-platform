const SHA256_LOWERCASE = /^[a-f0-9]{64}$/;

export function neyoraModelBlobKey(sha256: string): string | null {
  const h = sha256.trim().toLowerCase();
  if (!SHA256_LOWERCASE.test(h)) return null;
  return `neyora/models/sha256/${h.slice(0, 2)}/${h}`;
}

export function neyoraReleaseManifestKey(version: string): string {
  return `neyora/releases/${version}/release-manifest.json`;
}

export function neyoraChannelLatestKey(channel: string): string {
  return `neyora/channels/${channel}/latest.json`;
}

export function neyoraFullInstallerKey(version: string): string {
  return `neyora/releases/${version}/Neyora_Setup_${version}.exe`;
}

export function neyoraUpdateInstallerKey(version: string): string {
  return `neyora/releases/${version}/Neyora_Update_${version}.exe`;
}
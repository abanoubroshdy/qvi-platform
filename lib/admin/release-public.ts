/** Strip server-only fields before sending release rows to the browser. */
export type SanitizedReleaseRow = {
  id: string;
  product_code: string;
  version: string;
  channel: string;
  sha256: string;
  release_notes: string | null;
  is_published: boolean;
  created_at?: string;
  min_license?: string | null;
  fileSize?: number;
  mandatory: boolean;
  minOsVersion?: string;
  minFromVersion?: string;
  manifestKey?: string;
  updateFileSize?: number;
  updateSha256?: string;
  hasUpdatePackage?: boolean;
  hasManifest?: boolean;
};

type ReleaseDbRow = {
  id: string;
  product_code: string;
  version: string;
  channel: string;
  storage_path?: string;
  sha256: string;
  release_notes: string | null;
  is_published: boolean;
  created_at?: string;
  min_license?: string | null;
  file_size?: number | null;
  mandatory?: boolean;
  min_os_version?: string | null;
  min_from_version?: string | null;
  manifest_key?: string | null;
  update_storage_path?: string | null;
  update_sha256?: string | null;
  update_file_size?: number | null;
};

export function sanitizeReleaseRow(row: ReleaseDbRow): SanitizedReleaseRow {
  const {
    storage_path,
    update_storage_path,
    file_size,
    min_os_version,
    mandatory,
    min_from_version,
    manifest_key,
    update_sha256,
    update_file_size,
    ...rest
  } = row;
  void storage_path;
  void update_storage_path;
  return {
    ...rest,
    fileSize: file_size ?? undefined,
    mandatory: mandatory ?? false,
    minOsVersion: min_os_version ?? undefined,
    minFromVersion: min_from_version ?? undefined,
    manifestKey: manifest_key ?? undefined,
    updateSha256: update_sha256 ?? undefined,
    updateFileSize: update_file_size ?? undefined,
    hasUpdatePackage: Boolean(update_storage_path?.trim() || update_sha256?.trim()),
    hasManifest: Boolean(manifest_key?.trim()),
  };
}

export function sanitizeReleaseRows(rows: ReleaseDbRow[]): SanitizedReleaseRow[] {
  return rows.map(sanitizeReleaseRow);
}
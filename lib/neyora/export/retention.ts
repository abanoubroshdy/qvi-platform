import { NEYORA_EXPORT_PACKAGE_RETENTION_DAYS, NEYORA_RAW_RETENTION_DAYS } from "@/lib/neyora/telemetry/constants";

export function daysAgoUtc(days: number, now = Date.now()): Date {
  return new Date(now - days * 24 * 3600 * 1000);
}

export function rawRetentionCutoff(now = Date.now()): Date {
  return daysAgoUtc(NEYORA_RAW_RETENTION_DAYS, now);
}

export function exportPackageExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + NEYORA_EXPORT_PACKAGE_RETENTION_DAYS * 24 * 3600 * 1000);
}

/**
 * Raw rows are purged only when older than the retention window and not newer than the
 * latest successful export cutoff (so a failed monthly job does not delete unexported data).
 */
export function computeRawPurgeBefore(input: {
  retentionCutoff: Date;
  latestReadyCutoffTo: Date | null;
}): Date {
  if (!input.latestReadyCutoffTo) return input.retentionCutoff;
  return new Date(
    Math.min(input.retentionCutoff.getTime(), input.latestReadyCutoffTo.getTime()),
  );
}

export function currentExportPeriodLabel(cutoffTo: Date): string {
  const y = cutoffTo.getUTCFullYear();
  const m = String(cutoffTo.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}
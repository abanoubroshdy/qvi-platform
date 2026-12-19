import type { SupabaseClient } from "@supabase/supabase-js";
import {
  TELEMETRY_DAILY_UPLOAD_QUOTA,
  TELEMETRY_PRESIGN_SECONDS,
} from "@/lib/neyora/telemetry/constants";

/**
 * A `pending` row keeps its quota slot while its presigned URL can still be used,
 * plus a short grace period for the client to call /complete. After that it stops
 * counting, so abandoned uploads still free their slot.
 */
export const PENDING_RESERVATION_SECONDS = TELEMETRY_PRESIGN_SECONDS + 5 * 60;

/** Start and end (exclusive) of the UTC day that contains `at`, as ISO strings. */
export function utcDayBounds(at: Date = new Date()): { start: string; end: string } {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), 0, 0, 0, 0));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function startOfUtcDayIso(): string {
  return utcDayBounds().start;
}

export type CountOptions = {
  /** Count recent `pending` rows as reserved slots (upload-url). Off for the recheck in /complete. */
  includePending?: boolean;
  /** Leave one submission out of the count (the one being completed). */
  excludeSubmissionId?: string;
  /** Count the UTC day that contains this moment instead of today (the submission's own day in /complete). */
  dayOf?: Date;
};

/**
 * Number of uploads that count toward the daily quota, or `null` if the query failed.
 *
 * `completed_at` is set once on /complete and never cleared, so uploads that were accepted
 * and later moved to `erasure_requested` / `erased` keep counting.
 */
export async function queryDailyTelemetryUploads(
  client: SupabaseClient,
  userId: string,
  options: CountOptions = {},
): Promise<number | null> {
  const { start, end } = utcDayBounds(options.dayOf);
  const includePending = options.includePending ?? true;

  let filter = "completed_at.not.is.null";
  if (includePending) {
    const pendingSince = new Date(Date.now() - PENDING_RESERVATION_SECONDS * 1000).toISOString();
    filter += `,and(status.eq.pending,created_at.gte."${pendingSince}")`;
  }

  let query = client
    .from("neyora_training_submissions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .or(filter);

  if (options.excludeSubmissionId) {
    query = query.neq("id", options.excludeSubmissionId);
  }

  const { count, error } = await query.gte("created_at", start).lt("created_at", end);

  if (error) return null;
  return count ?? 0;
}

/** Same as queryDailyTelemetryUploads, but fails closed: a query error counts as a full quota. */
export async function countDailyTelemetryUploads(
  client: SupabaseClient,
  userId: string,
  options: CountOptions = {},
): Promise<number> {
  const count = await queryDailyTelemetryUploads(client, userId, options);
  return count ?? TELEMETRY_DAILY_UPLOAD_QUOTA;
}

export function isWithinDailyQuota(count: number): boolean {
  return count < TELEMETRY_DAILY_UPLOAD_QUOTA;
}

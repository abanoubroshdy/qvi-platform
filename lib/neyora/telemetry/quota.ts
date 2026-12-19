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

export function startOfUtcDayIso(): string {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  return start.toISOString();
}

type CountOptions = {
  /** Count recent `pending` rows as reserved slots (upload-url). Off for the recheck in /complete. */
  includePending?: boolean;
  /** Leave one submission out of the count (the one being completed). */
  excludeSubmissionId?: string;
};

export async function countDailyTelemetryUploads(
  client: SupabaseClient,
  userId: string,
  options: CountOptions = {},
): Promise<number> {
  const since = startOfUtcDayIso();
  const includePending = options.includePending ?? true;

  // `completed_at` is set once on /complete and never cleared, so uploads that were
  // accepted and later moved to `erasure_requested` / `erased` keep counting.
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

  const { count, error } = await query.gte("created_at", since);

  if (error) return TELEMETRY_DAILY_UPLOAD_QUOTA;
  return count ?? 0;
}

export function isWithinDailyQuota(count: number): boolean {
  return count < TELEMETRY_DAILY_UPLOAD_QUOTA;
}

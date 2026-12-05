import type { SupabaseClient } from "@supabase/supabase-js";
import { NEYORA_MODEL_TARGETS } from "@/lib/neyora/telemetry/constants";

export const TRAINING_STATUS_FILTERS = ["pending", "completed", "rejected", "erasure_requested", "erased"] as const;
export type TrainingStatusFilter = (typeof TRAINING_STATUS_FILTERS)[number];

export type TrainingSubmissionFilters = {
  status?: TrainingStatusFilter | null;
  modelTarget?: string | null;
  email?: string | null;
  since?: string | null;
  until?: string | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyTrainingSubmissionFilters(query: any, filters: TrainingSubmissionFilters) {
  let q = query;
  if (filters.status) q = q.eq("status", filters.status);
  if (filters.modelTarget && (NEYORA_MODEL_TARGETS as readonly string[]).includes(filters.modelTarget)) {
    q = q.eq("model_target", filters.modelTarget);
  }
  if (filters.email?.trim()) {
    q = q.ilike("email", `%${filters.email.trim().replaceAll("%", "")}%`);
  }
  if (filters.since) q = q.gte("created_at", filters.since);
  if (filters.until) q = q.lte("created_at", filters.until);
  return q;
}

export function parseTrainingFiltersFromUrl(url: URL): TrainingSubmissionFilters {
  const status = url.searchParams.get("status")?.trim();
  const modelTarget = url.searchParams.get("model_target")?.trim();
  const email = url.searchParams.get("email")?.trim();
  const since = url.searchParams.get("since")?.trim();
  const until = url.searchParams.get("until")?.trim();

  const normalizedStatus =
    status && (TRAINING_STATUS_FILTERS as readonly string[]).includes(status)
      ? (status as TrainingStatusFilter)
      : null;

  return {
    status: normalizedStatus,
    modelTarget: modelTarget || null,
    email: email || null,
    since: since || null,
    until: until || null,
  };
}

export async function fetchTrainingSubmissionAggregates(
  client: SupabaseClient,
  filters: TrainingSubmissionFilters,
): Promise<{ byStatus: Record<string, number>; byTarget: Record<string, number> }> {
  const byStatus: Record<string, number> = {};
  const byTarget: Record<string, number> = {};

  await Promise.all([
    ...TRAINING_STATUS_FILTERS.map(async (status) => {
      let q = client.from("neyora_training_submissions").select("id", { count: "exact", head: true });
      q = applyTrainingSubmissionFilters(q, { ...filters, status });
      const { count } = await q;
      byStatus[status] = count ?? 0;
    }),
    ...NEYORA_MODEL_TARGETS.map(async (target) => {
      let q = client.from("neyora_training_submissions").select("id", { count: "exact", head: true });
      q = applyTrainingSubmissionFilters(q, { ...filters, modelTarget: target });
      const { count } = await q;
      byTarget[target] = count ?? 0;
    }),
  ]);

  return { byStatus, byTarget };
}

export async function attachAuthEmails<T extends { id: string }>(
  client: SupabaseClient,
  profiles: T[],
): Promise<(T & { email: string | null })[]> {
  const enriched = await Promise.all(
    profiles.map(async (row) => {
      const { data } = await client.auth.admin.getUserById(row.id);
      return { ...row, email: data.user?.email?.trim() ?? null };
    }),
  );
  return enriched;
}
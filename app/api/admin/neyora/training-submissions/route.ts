import { parsePaginationFromUrl } from "@/lib/admin/pagination";
import {
  applyTrainingSubmissionFilters,
  fetchTrainingSubmissionAggregates,
  parseTrainingFiltersFromUrl,
} from "@/lib/admin/neyora-filters";
import { requireSiteAdmin } from "@/lib/admin/guard";
import { jsonResponse } from "@/lib/licensing/http";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export async function GET(request: Request) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const url = new URL(request.url);
  const filters = parseTrainingFiltersFromUrl(url);
  const { limit, offset } = parsePaginationFromUrl(url);

  let query = client
    .from("neyora_training_submissions")
    .select(
      "id, user_id, email, model_target, r2_key, content_type, status, sha256, size_bytes, sample_count, app_version, metadata, created_at, completed_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  query = applyTrainingSubmissionFilters(query, filters);

  const [{ data, error, count }, aggregates] = await Promise.all([
    query,
    fetchTrainingSubmissionAggregates(client, filters),
  ]);

  if (error) return jsonResponse({ error: error.message }, 500);

  return jsonResponse({
    submissions: data ?? [],
    total: count ?? 0,
    limit,
    offset,
    aggregates,
  });
}
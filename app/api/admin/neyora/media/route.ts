import { parsePaginationFromUrl } from "@/lib/admin/pagination";
import {
  applyTrainingSubmissionFilters,
  parseTrainingFiltersFromUrl,
} from "@/lib/admin/neyora-filters";
import { classifyNeyoraSubmissionMedia } from "@/lib/neyora/admin-media";
import { requireSiteAdmin } from "@/lib/admin/guard";
import { jsonResponse } from "@/lib/licensing/http";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const MEDIA_OR_FILTER =
  "content_type.ilike.audio%,content_type.eq.application/x-midi,content_type.eq.audio/midi,r2_key.ilike.%.wav,r2_key.ilike.%.flac,r2_key.ilike.%.mp3,r2_key.ilike.%.ogg,r2_key.ilike.%.mid,r2_key.ilike.%.midi";

export async function GET(request: Request) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const url = new URL(request.url);
  const filters = parseTrainingFiltersFromUrl(url);
  const mediaKind = url.searchParams.get("kind")?.trim();
  const { limit, offset } = parsePaginationFromUrl(url);

  let query = client
    .from("neyora_training_submissions")
    .select("id, email, model_target, r2_key, content_type, status, size_bytes, created_at", { count: "exact" })
    .or(MEDIA_OR_FILTER)
    .order("created_at", { ascending: false });

  query = applyTrainingSubmissionFilters(query, filters);

  const { data, error, count } = await query.range(0, 999);
  if (error) return jsonResponse({ error: error.message }, 500);

  let items = (data ?? [])
    .map((row) => {
      const kind = classifyNeyoraSubmissionMedia(row);
      if (!kind) return null;
      return { ...row, media_kind: kind };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  if (mediaKind === "audio") items = items.filter((row) => row.media_kind === "audio");
  if (mediaKind === "midi") items = items.filter((row) => row.media_kind === "midi");

  const total = items.length;
  const page = items.slice(offset, offset + limit);

  return jsonResponse({
    items: page,
    total,
    scanned: count ?? data?.length ?? 0,
    limit,
    offset,
  });
}
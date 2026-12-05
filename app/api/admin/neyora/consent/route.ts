import { parsePaginationFromUrl } from "@/lib/admin/pagination";
import { attachAuthEmails } from "@/lib/admin/neyora-filters";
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
  const emailFilter = url.searchParams.get("email")?.trim();
  const { limit, offset } = parsePaginationFromUrl(url);

  let query = client
    .from("profiles")
    .select(
      "id, training_metadata_consent, training_audio_consent, chat_data_consent, chat_license_mode, training_consented_at, training_consent_updated_at, chat_consent_updated_at",
      { count: "exact" },
    )
    .or(
      "training_metadata_consent.eq.true,training_audio_consent.eq.true,chat_data_consent.eq.true,chat_license_mode.not.is.null",
    )
    .order("training_consent_updated_at", { ascending: false, nullsFirst: false })
    .range(offset, offset + limit - 1);

  if (emailFilter) {
    const { data: matches } = await client
      .from("neyora_training_submissions")
      .select("user_id")
      .ilike("email", `%${emailFilter.replaceAll("%", "")}%`)
      .limit(200);
    const ids = Array.from(new Set((matches ?? []).map((m) => m.user_id)));
    if (ids.length === 0) {
      return jsonResponse({ profiles: [], total: 0, limit, offset });
    }
    query = query.in("id", ids);
  }

  const { data, error, count } = await query;
  if (error) return jsonResponse({ error: error.message }, 500);

  const profiles = await attachAuthEmails(client, data ?? []);

  if (emailFilter) {
    const needle = emailFilter.toLowerCase();
    const filtered = profiles.filter((p) => p.email?.toLowerCase().includes(needle));
    return jsonResponse({
      profiles: filtered,
      total: filtered.length,
      limit,
      offset,
    });
  }

  return jsonResponse({
    profiles,
    total: count ?? 0,
    limit,
    offset,
  });
}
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
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? "20")));

  const { data, error } = await client
    .from("neyora_export_packages")
    .select(
      "id, period_label, cutoff_from, cutoff_to, status, manifest, r2_prefix, created_at, downloaded_at, download_confirmed_at, expires_at, error",
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return jsonResponse({ error: error.message }, 500);

  return jsonResponse({ packages: data ?? [] });
}
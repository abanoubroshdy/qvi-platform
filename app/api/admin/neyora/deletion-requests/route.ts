import { parsePaginationFromUrl } from "@/lib/admin/pagination";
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
  const status = url.searchParams.get("status")?.trim() || "pending";
  const { limit, offset } = parsePaginationFromUrl(url);

  let query = client
    .from("neyora_telemetry_deletion_requests")
    .select(
      "id, user_id, license_id, install_id, account_id_hash, scope, status, objects_deleted, created_at, due_by, completed_at, error",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (status !== "all") query = query.eq("status", status);

  const { data, error, count } = await query;
  if (error) return jsonResponse({ error: error.message }, 500);

  const userIds = Array.from(new Set((data ?? []).map((r) => r.user_id)));
  const emailByUser = new Map<string, string | null>();
  await Promise.all(
    userIds.map(async (id) => {
      const { data: authData } = await client.auth.admin.getUserById(id);
      emailByUser.set(id, authData.user?.email?.trim() ?? null);
    }),
  );

  const requests = (data ?? []).map((row) => ({
    ...row,
    email: emailByUser.get(row.user_id) ?? null,
  }));

  return jsonResponse({
    requests,
    total: count ?? 0,
    limit,
    offset,
  });
}
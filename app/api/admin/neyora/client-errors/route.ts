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
  const errorCode = url.searchParams.get("error_code")?.trim();
  const email = url.searchParams.get("email")?.trim();
  const since = url.searchParams.get("since")?.trim();
  const until = url.searchParams.get("until")?.trim();
  const { limit, offset } = parsePaginationFromUrl(url);

  let query = client
    .from("neyora_client_errors")
    .select("id, user_id, email, app_version, os, error_code, message, details, created_at", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (errorCode) query = query.eq("error_code", errorCode);
  if (email) query = query.ilike("email", `%${email.replaceAll("%", "")}%`);
  if (since) query = query.gte("created_at", since);
  if (until) query = query.lte("created_at", until);

  let countQuery = client.from("neyora_client_errors").select("error_code");
  if (errorCode) countQuery = countQuery.eq("error_code", errorCode);
  if (email) countQuery = countQuery.ilike("email", `%${email.replaceAll("%", "")}%`);
  if (since) countQuery = countQuery.gte("created_at", since);
  if (until) countQuery = countQuery.lte("created_at", until);

  const [{ data, error, count }, { data: codeRows, error: codeError }] = await Promise.all([
    query,
    countQuery,
  ]);

  if (error) return jsonResponse({ error: error.message }, 500);
  if (codeError) return jsonResponse({ error: codeError.message }, 500);

  const byErrorCode: Record<string, number> = {};
  for (const row of codeRows ?? []) {
    const code = row.error_code ?? "unknown";
    byErrorCode[code] = (byErrorCode[code] ?? 0) + 1;
  }

  return jsonResponse({
    errors: data ?? [],
    total: count ?? 0,
    limit,
    offset,
    byErrorCode,
  });
}
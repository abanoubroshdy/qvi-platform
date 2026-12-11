import { requireSiteAdmin } from "@/lib/admin/guard";
import { jsonResponse } from "@/lib/licensing/http";
import { createServiceSupabaseClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

type CorrectionRow = {
  field: string;
  agent_value: string | null;
  user_value: string;
  model_version: string | null;
};

export async function GET(request: Request) {
  const guard = await requireSiteAdmin(request);
  if (!guard.ok) return guard.response;

  const client = createServiceSupabaseClient();
  if (!client) return jsonResponse({ error: "Not configured" }, 503);

  const url = new URL(request.url);
  const exportJsonl = url.searchParams.get("export") === "jsonl";

  const { data, error } = await client
    .from("neyora_corrections")
    .select(
      "id, account_id, install_id, created_at, field, agent_value, user_value, bar_start, bar_end, request_text, context, consent_basis, license_mode, app_version, model_version, turn_id, midi_r2_key",
    )
    .order("created_at", { ascending: false })
    .limit(exportJsonl ? 50_000 : 5_000);

  if (error) return jsonResponse({ error: error.message }, 500);
  const rows = (data ?? []) as CorrectionRow[];

  if (exportJsonl) {
    const lines = (data ?? []).map((row) => JSON.stringify(row)).join("\n");
    return new Response(`${lines}\n`, {
      status: 200,
      headers: {
        "content-type": "application/x-ndjson",
        "content-disposition": 'attachment; filename="neyora-corrections.ndjson"',
      },
    });
  }

  const byField: Record<string, number> = {};
  const pairs: Record<string, number> = {};
  const byModel: Record<string, number> = {};
  for (const row of rows) {
    byField[row.field] = (byField[row.field] ?? 0) + 1;
    const agent = row.agent_value ?? "";
    const pairKey = `${agent}→${row.user_value}`;
    pairs[pairKey] = (pairs[pairKey] ?? 0) + 1;
    const model = row.model_version ?? "unknown";
    byModel[model] = (byModel[model] ?? 0) + 1;
  }

  const topPairs = Object.entries(pairs)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([pair, count]) => ({ pair, count }));

  return jsonResponse({
    total: rows.length,
    by_field: byField,
    by_model_version: byModel,
    top_pairs: topPairs,
  });
}
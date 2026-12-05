import type { SupabaseClient } from "@supabase/supabase-js";

/** User ids excluded from exports (any deletion request, pending or completed). */
export async function loadExcludedUserIds(client: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await client.from("neyora_training_exclusions").select("user_id");
  if (error) throw new Error(error.message);
  const set = new Set<string>();
  for (const row of data ?? []) {
    const id = (row as { user_id?: string }).user_id;
    if (id) set.add(id);
  }
  return set;
}
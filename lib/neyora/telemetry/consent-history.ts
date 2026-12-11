import type { SupabaseClient } from "@supabase/supabase-js";

type HistoryInsert = {
  userId: string;
  consentField: string;
  consentValue: unknown;
  consentVersion?: string | null;
  licenseId?: string | null;
  installId?: string | null;
};

export async function recordConsentHistory(
  client: SupabaseClient,
  rows: HistoryInsert[],
): Promise<void> {
  if (rows.length === 0) return;
  const payload = rows.map((row) => ({
    user_id: row.userId,
    consent_field: row.consentField,
    consent_value: row.consentValue,
    consent_version: row.consentVersion ?? null,
    license_id: row.licenseId ?? null,
    install_id: row.installId ?? null,
  }));
  const { error } = await client.from("neyora_consent_history").insert(payload);
  if (error) {
    console.error("[consent-history]", error);
  }
}
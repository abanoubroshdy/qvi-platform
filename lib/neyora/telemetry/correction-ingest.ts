import { NEYORA_TRIAL_TERMS_ALL_DATA_V1 } from "@/lib/neyora/telemetry/constants";

export const CORRECTION_FIELDS = ["maqam", "root", "region_maqam", "degree"] as const;
export type CorrectionField = (typeof CORRECTION_FIELDS)[number];

export type CorrectionV1Line = {
  schema_version: "correction.v1";
  field: CorrectionField;
  agent_value?: string | null;
  user_value: string;
  bar_start?: number | null;
  bar_end?: number | null;
  request_text?: string | null;
  context?: Record<string, unknown>;
  consent_basis: "trial_condition" | "paid_opt_in";
  license_mode: "trial" | "full";
  app_version?: string | null;
  model_version?: string | null;
  turn_id?: string | null;
  install_id?: string | null;
  midi_included?: boolean;
  midi?: { notes?: unknown[] };
};

export type CorrectionConsentProfile = {
  correction_midi_consent: boolean;
  trial_terms_version: string | null;
};

export type CorrectionConsentLicense = {
  is_trial: boolean;
};

export function validateCorrectionV1Line(
  raw: unknown,
): { ok: true; value: CorrectionV1Line } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid correction line." };
  }
  const line = raw as Record<string, unknown>;
  if (line.schema_version !== "correction.v1") {
    return { ok: false, error: "Unsupported schema_version." };
  }
  const field = line.field;
  if (typeof field !== "string" || !(CORRECTION_FIELDS as readonly string[]).includes(field)) {
    return { ok: false, error: "Invalid field." };
  }
  if (typeof line.user_value !== "string" || line.user_value.length > 64) {
    return { ok: false, error: "Invalid user_value." };
  }
  if (line.request_text !== undefined && line.request_text !== null) {
    if (typeof line.request_text !== "string" || line.request_text.length > 2000) {
      return { ok: false, error: "Invalid request_text." };
    }
  }
  if (line.consent_basis !== "trial_condition" && line.consent_basis !== "paid_opt_in") {
    return { ok: false, error: "Invalid consent_basis." };
  }
  if (line.license_mode !== "trial" && line.license_mode !== "full") {
    return { ok: false, error: "Invalid license_mode." };
  }
  if (line.agent_value !== undefined && line.agent_value !== null && typeof line.agent_value !== "string") {
    return { ok: false, error: "Invalid agent_value." };
  }
  let midiNotes: unknown[] | undefined;
  if (line.midi !== undefined && line.midi !== null) {
    if (typeof line.midi !== "object" || Array.isArray(line.midi)) {
      return { ok: false, error: "Invalid midi." };
    }
    const notes = (line.midi as { notes?: unknown }).notes;
    if (!Array.isArray(notes) || notes.length > 640) {
      return { ok: false, error: "Invalid midi.notes." };
    }
    for (const note of notes) {
      if (!note || typeof note !== "object" || Array.isArray(note)) {
        return { ok: false, error: "Invalid midi note." };
      }
      const n = note as Record<string, unknown>;
      const p = n.p;
      const t = n.t;
      const d = n.d;
      const v = n.v;
      if (typeof p !== "number" || !Number.isInteger(p) || p < 0 || p > 127) {
        return { ok: false, error: "Invalid note.p." };
      }
      if (typeof t !== "number" || t < 0 || !Number.isFinite(t)) {
        return { ok: false, error: "Invalid note.t." };
      }
      if (typeof d !== "number" || d <= 0 || !Number.isFinite(d)) {
        return { ok: false, error: "Invalid note.d." };
      }
      if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 127) {
        return { ok: false, error: "Invalid note.v." };
      }
      if (n.c !== undefined && (typeof n.c !== "number" || !Number.isFinite(n.c))) {
        return { ok: false, error: "Invalid note.c." };
      }
    }
    midiNotes = notes;
  }

  return {
    ok: true,
    value: {
      schema_version: "correction.v1",
      field: field as CorrectionField,
      agent_value: typeof line.agent_value === "string" ? line.agent_value : null,
      user_value: line.user_value,
      bar_start: typeof line.bar_start === "number" ? line.bar_start : null,
      bar_end: typeof line.bar_end === "number" ? line.bar_end : null,
      request_text: typeof line.request_text === "string" ? line.request_text : null,
      context:
        line.context && typeof line.context === "object" && !Array.isArray(line.context)
          ? (line.context as Record<string, unknown>)
          : {},
      consent_basis: line.consent_basis,
      license_mode: line.license_mode,
      app_version: typeof line.app_version === "string" ? line.app_version.slice(0, 64) : null,
      model_version: typeof line.model_version === "string" ? line.model_version.slice(0, 64) : null,
      turn_id: typeof line.turn_id === "string" ? line.turn_id.slice(0, 128) : null,
      install_id: typeof line.install_id === "string" ? line.install_id.slice(0, 64) : null,
      midi_included: line.midi_included === true || Boolean(midiNotes?.length),
      midi: midiNotes ? { notes: midiNotes } : undefined,
    },
  };
}

export function correctionConsentAllowed(
  line: CorrectionV1Line,
  profile: CorrectionConsentProfile,
  license: CorrectionConsentLicense,
): boolean {
  if (line.consent_basis === "paid_opt_in") {
    return profile.correction_midi_consent === true;
  }
  if (line.consent_basis === "trial_condition") {
    return (
      license.is_trial === true &&
      line.license_mode === "trial" &&
      profile.trial_terms_version === NEYORA_TRIAL_TERMS_ALL_DATA_V1
    );
  }
  return false;
}

export function buildCorrectionMidiKey(correctionId: string, createdAt: Date): string {
  const yyyy = createdAt.getUTCFullYear();
  const mm = String(createdAt.getUTCMonth() + 1).padStart(2, "0");
  return `lm/corrections/${yyyy}/${mm}/${correctionId}.json`;
}
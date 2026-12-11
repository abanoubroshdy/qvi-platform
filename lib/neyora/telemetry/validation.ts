import {
  AUDIO_CONTENT_TYPES,
  AUDIO_MAX_BYTES,
  AUDIO_MODEL_TARGETS,
  METADATA_CONTENT_TYPES,
  METADATA_MAX_BYTES,
  METADATA_MODEL_TARGETS,
  NEYORA_MODEL_TARGETS,
  type NeyoraModelTarget,
} from "@/lib/neyora/telemetry/constants";

export type UploadValidationResult =
  | { ok: true; modelTarget: NeyoraModelTarget; contentType: string; sizeBytes: number }
  | { ok: false; error: string; errorCode: string };

export function isNeyoraModelTarget(value: string): value is NeyoraModelTarget {
  return (NEYORA_MODEL_TARGETS as readonly string[]).includes(value);
}

export function modelRequiresAudioConsent(modelTarget: NeyoraModelTarget): boolean {
  return (AUDIO_MODEL_TARGETS as readonly string[]).includes(modelTarget);
}

export function modelRequiresMetadataConsent(modelTarget: NeyoraModelTarget): boolean {
  return (METADATA_MODEL_TARGETS as readonly string[]).includes(modelTarget);
}

export function validateTrainingUploadRequest(input: {
  modelTarget: string;
  contentType: string;
  sizeBytes: number;
  fileExtension?: string | null;
}): UploadValidationResult {
  const modelTarget = input.modelTarget.trim();
  if (!isNeyoraModelTarget(modelTarget)) {
    return { ok: false, error: "Unknown model target.", errorCode: "invalid_model_target" };
  }

  const contentType = input.contentType.trim().toLowerCase();
  if (!contentType) {
    return { ok: false, error: "Content-Type is required.", errorCode: "invalid_content_type" };
  }

  const sizeBytes = input.sizeBytes;
  if (!Number.isFinite(sizeBytes) || sizeBytes < 1 || !Number.isInteger(sizeBytes)) {
    return { ok: false, error: "size_bytes must be a positive integer.", errorCode: "invalid_size" };
  }

  const isAudio = modelRequiresAudioConsent(modelTarget);
  const allowedTypes = isAudio ? AUDIO_CONTENT_TYPES : METADATA_CONTENT_TYPES;
  const maxBytes = isAudio ? AUDIO_MAX_BYTES : METADATA_MAX_BYTES;

  if (!(allowedTypes as readonly string[]).includes(contentType)) {
    return { ok: false, error: "Content-Type is not allowed for this model.", errorCode: "invalid_content_type" };
  }

  if (sizeBytes > maxBytes) {
    return { ok: false, error: "File exceeds the size limit for this tier.", errorCode: "file_too_large" };
  }

  const ext = input.fileExtension?.trim().toLowerCase().replace(/^\./, "") ?? "";
  if (ext) {
    const expectedByType: Record<string, string[]> = {
      "application/json": ["json"],
      "application/x-ndjson": ["ndjson", "jsonl"],
      "application/octet-stream": ["npz", "bin"],
      "audio/ogg": ["ogg", "oga"],
      "audio/flac": ["flac"],
    };
    const allowedExt = expectedByType[contentType];
    if (allowedExt && !allowedExt.includes(ext)) {
      return { ok: false, error: "File extension does not match Content-Type.", errorCode: "invalid_extension" };
    }
  }

  return { ok: true, modelTarget, contentType, sizeBytes };
}

export type ProfileTrainingConsent = {
  training_metadata_consent: boolean;
  training_audio_consent: boolean;
  correction_midi_consent?: boolean | null;
  full_session_audio_consent?: boolean | null;
  trial_terms_version?: string | null;
  training_consent_version: string | null;
  training_consented_at: string | null;
  training_consent_updated_at: string | null;
  /** Agent-chat sharing (0018): mandatory on trial after accepting the trial terms, opt-in on full licenses. */
  chat_data_consent?: boolean | null;
};

export function hasConsentForModel(
  profile: Pick<ProfileTrainingConsent, "training_metadata_consent" | "training_audio_consent"> &
    Partial<Pick<ProfileTrainingConsent, "chat_data_consent">>,
  modelTarget: NeyoraModelTarget,
): boolean {
  if (modelRequiresAudioConsent(modelTarget)) return profile.training_audio_consent === true;
  if (modelTarget === "lm" && profile.chat_data_consent === true) return true;
  return profile.training_metadata_consent === true;
}

export type ChatConsentInput = {
  chat_data_consent?: unknown;
  license_mode?: unknown;
  trial_terms_version?: unknown;
  trial_terms_accepted_at?: unknown;
  chat_terms_version?: unknown;
};

/** Validates the optional chat-consent fields the desktop app sends with POST /consent. */
export function buildChatConsentPatch(
  input: ChatConsentInput,
): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string } {
  const patch: Record<string, unknown> = {};
  if (input.chat_data_consent !== undefined) {
    if (typeof input.chat_data_consent !== "boolean") return { ok: false, error: "chat_data_consent must be a boolean." };
    patch.chat_data_consent = input.chat_data_consent;
    patch.chat_consent_updated_at = new Date().toISOString();
  }
  if (input.license_mode !== undefined) {
    if (input.license_mode !== "trial" && input.license_mode !== "full") return { ok: false, error: "license_mode must be trial|full." };
    patch.chat_license_mode = input.license_mode;
  }
  for (const key of ["trial_terms_version", "chat_terms_version"] as const) {
    const v = input[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string" || v.length > 64) return { ok: false, error: `${key} must be a short string.` };
    patch[key] = v;
  }
  if (input.trial_terms_accepted_at !== undefined && input.trial_terms_accepted_at !== null) {
    const t = typeof input.trial_terms_accepted_at === "string" ? Date.parse(input.trial_terms_accepted_at) : NaN;
    if (!Number.isFinite(t)) return { ok: false, error: "trial_terms_accepted_at must be an ISO timestamp." };
    patch.trial_terms_accepted_at = new Date(t).toISOString();
  }
  return { ok: true, patch };
}

export type ConsentUpdateInput = {
  training_metadata_consent?: boolean;
  training_audio_consent?: boolean;
  training_consent_version?: string;
};

export function buildConsentPatch(
  current: ProfileTrainingConsent,
  input: ConsentUpdateInput,
): Partial<ProfileTrainingConsent> & { training_consent_updated_at: string } {
  const now = new Date().toISOString();
  const nextMetadata = input.training_metadata_consent ?? current.training_metadata_consent;
  const nextAudio = input.training_audio_consent ?? current.training_audio_consent;
  const version = input.training_consent_version?.trim();

  const patch: Partial<ProfileTrainingConsent> & { training_consent_updated_at: string } = {
    training_metadata_consent: nextMetadata,
    training_audio_consent: nextAudio,
    training_consent_updated_at: now,
  };

  const optedIn = nextMetadata || nextAudio;
  const wasOptedIn = current.training_metadata_consent || current.training_audio_consent;

  if (optedIn) {
    patch.training_consent_version = version || current.training_consent_version || null;
    if (!wasOptedIn || !current.training_consented_at) {
      patch.training_consented_at = now;
    }
  } else {
    patch.training_consent_version = null;
    patch.training_consented_at = null;
  }

  return patch;
}
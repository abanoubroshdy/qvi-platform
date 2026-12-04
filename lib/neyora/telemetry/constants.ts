export const NEYORA_TRAINING_CONSENT_VERSION = "2026-12-05-beta";

export const NEYORA_MODEL_TARGETS = ["lm", "composer", "performer", "rmvpe"] as const;
export type NeyoraModelTarget = (typeof NEYORA_MODEL_TARGETS)[number];

export const METADATA_MODEL_TARGETS: readonly NeyoraModelTarget[] = ["lm", "composer", "performer"];
export const AUDIO_MODEL_TARGETS: readonly NeyoraModelTarget[] = ["rmvpe"];

export const METADATA_MAX_BYTES = 2 * 1024 * 1024;
export const AUDIO_MAX_BYTES = 10 * 1024 * 1024;

export const METADATA_CONTENT_TYPES = [
  "application/json",
  "application/x-ndjson",
  "application/octet-stream",
] as const;

export const AUDIO_CONTENT_TYPES = ["audio/ogg", "audio/flac"] as const;

export const TELEMETRY_PRESIGN_SECONDS = 10 * 60;

/** Agent-chat data (chat_turn.v1, gzip JSONL batches under model_target "lm"). */
export const NEYORA_CHAT_TERMS_VERSION = "2026-12-05-beta";
export const NEYORA_TRIAL_TERMS_VERSION = "2026-12-05-beta";
/** Max erasure jobs processed per cron invocation. */
export const NEYORA_ERASURE_CRON_BATCH_REQUESTS = 25;
/** Raw chat batches are deleted after 18 months (R2 lifecycle rule on the lm/ prefix + this constant for jobs). */
export const NEYORA_CHAT_RETENTION_DAYS = 548;
/** Erasure requests must be completed within this many days (GDPR art. 12(3): one month). */
export const NEYORA_ERASURE_SLA_DAYS = 30;
/** Max delete requests per user per UTC day. */
export const TELEMETRY_DAILY_DELETE_QUOTA = 5;

/** Max upload-url requests per user per UTC day. */
export const TELEMETRY_DAILY_UPLOAD_QUOTA = 100;

export const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  "application/json": "json",
  "application/x-ndjson": "ndjson",
  "application/octet-stream": "npz",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
};
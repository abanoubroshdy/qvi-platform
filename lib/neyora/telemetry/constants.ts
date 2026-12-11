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
/** Trial terms required for correction.v1 under trial_condition consent. */
export const NEYORA_TRIAL_TERMS_ALL_DATA_V1 = "2026-12-05-all-data-v1";
/** Max erasure jobs processed per cron invocation. */
export const NEYORA_ERASURE_CRON_BATCH_REQUESTS = 25;
/** Raw telemetry (DB rows and R2 objects) is purged after this many days once exported in a monthly package. */
export const NEYORA_RAW_RETENTION_DAYS = 30;
/** @deprecated Use NEYORA_RAW_RETENTION_DAYS. */
export const NEYORA_CHAT_RETENTION_DAYS = NEYORA_RAW_RETENTION_DAYS;

/** Export packages expire and are removed from R2 after this many days unless confirmed sooner. */
export const NEYORA_EXPORT_PACKAGE_RETENTION_DAYS = 30;

/** Target max uncompressed part size before splitting (export writes gzip; parts stay under this budget in memory). */
export const NEYORA_EXPORT_MAX_PART_BYTES = 500 * 1024 * 1024;

/** Submissions / DB rows processed per export cron invocation (resumable via build_state). */
export const NEYORA_EXPORT_BUILD_BATCH_ROWS = 40;

/** Admin-signed download URL lifetime. */
export const NEYORA_EXPORT_DOWNLOAD_PRESIGN_SECONDS = 15 * 60;
/** Erasure requests must be completed within this many days (GDPR art. 12(3): one month). */
export const NEYORA_ERASURE_SLA_DAYS = 30;
/** Max delete requests per user per UTC day. */
export const TELEMETRY_DAILY_DELETE_QUOTA = 5;

/** Max upload-url requests per user per UTC day. */
export const TELEMETRY_DAILY_UPLOAD_QUOTA = 100;

/** Gzip JSONL telemetry batch POST limits. */
export const TELEMETRY_BATCH_MAX_LINES = 50;
export const TELEMETRY_BATCH_MAX_LINE_BYTES = 32 * 1024;
export const TELEMETRY_BATCH_MAX_BYTES = 256 * 1024;
export const TELEMETRY_BATCH_MAX_UNCOMPRESSED_BYTES =
  TELEMETRY_BATCH_MAX_LINES * TELEMETRY_BATCH_MAX_LINE_BYTES;

export const TELEMETRY_BATCH_CONTENT_TYPES = ["application/gzip", "application/x-gzip", "application/octet-stream"] as const;

export const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  "application/json": "json",
  "application/x-ndjson": "ndjson",
  "application/octet-stream": "npz",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
};
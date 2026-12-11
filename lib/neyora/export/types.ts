export type ExportPackageStatus = "building" | "ready" | "failed" | "deleted";

export type ManifestPart = {
  key: string;
  filename: string;
  record_type: string;
  part_index: number;
  byte_size: number;
  sha256: string;
  record_count: number;
};

export type ExportManifest = {
  version: 1;
  period_label: string;
  cutoff_from: string;
  cutoff_to: string;
  built_at: string | null;
  record_counts: Record<string, number>;
  parts: ManifestPart[];
  audio_zip?: {
    key: string;
    filename: string;
    byte_size: number;
    sha256: string;
    file_count: number;
  };
  exclusions: {
    deletion_request_user_ids: number;
  };
};

export type ExportBuildState = {
  phase: "ndjson" | "corrections" | "audio" | "manifest" | "done";
  submission_offset: number;
  correction_offset: number;
  corrections_complete?: boolean;
  client_error_offset: number;
  open_parts: Record<string, { part_index: number; record_count: number; uncompressed_bytes: number }>;
  audio_keys: string[];
};

export type ClassifiedRecordType =
  | "chat_turn.v1"
  | "chat_turn_label.v1"
  | "correction.v1"
  | "training_submission.v1"
  | "client_error.v1";

export const EXPORT_RECORD_TYPES: readonly ClassifiedRecordType[] = [
  "chat_turn.v1",
  "chat_turn_label.v1",
  "correction.v1",
  "training_submission.v1",
  "client_error.v1",
] as const;
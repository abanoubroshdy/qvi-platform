import type { ClassifiedRecordType } from "@/lib/neyora/export/types";

const KNOWN_SCHEMAS = new Set<string>([
  "chat_turn.v1",
  "chat_turn_label.v1",
  "correction.v1",
]);

function schemaFromMetadata(metadata: Record<string, unknown> | null | undefined): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const raw =
    metadata.schema ??
    metadata.record_type ??
    metadata.schema_version ??
    metadata.kind;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Maps a training submission row to an export NDJSON stream type. */
export function classifyTrainingSubmission(input: {
  model_target: string;
  content_type: string;
  metadata: Record<string, unknown> | null | undefined;
}): ClassifiedRecordType {
  const schema = schemaFromMetadata(input.metadata);
  if (schema && KNOWN_SCHEMAS.has(schema)) {
    return schema as ClassifiedRecordType;
  }
  if (input.model_target === "lm") return "chat_turn.v1";
  if (input.model_target === "composer" || input.model_target === "performer") return "correction.v1";
  return "training_submission.v1";
}

export function isAudioR2Key(modelTarget: string): boolean {
  return modelTarget === "rmvpe";
}
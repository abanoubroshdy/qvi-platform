const AUDIO_CONTENT_PREFIX = "audio/";
const MIDI_CONTENT_TYPES = new Set(["audio/midi", "audio/x-midi", "application/x-midi"]);

const AUDIO_EXT = /\.(wav|flac|mp3|ogg)(?:\?.*)?$/i;
const MIDI_EXT = /\.midi?(?:\?.*)?$/i;

export type NeyoraMediaKind = "audio" | "midi";

export function classifyNeyoraSubmissionMedia(row: {
  content_type: string;
  r2_key: string;
}): NeyoraMediaKind | null {
  const contentType = row.content_type.trim().toLowerCase();
  const key = row.r2_key.trim().toLowerCase();

  if (contentType.startsWith(AUDIO_CONTENT_PREFIX) && !MIDI_CONTENT_TYPES.has(contentType)) {
    if (MIDI_EXT.test(key)) return "midi";
    return "audio";
  }
  if (MIDI_CONTENT_TYPES.has(contentType) || MIDI_EXT.test(key)) return "midi";
  if (AUDIO_EXT.test(key)) return "audio";
  return null;
}

export function isNeyoraMediaSubmission(row: { content_type: string; r2_key: string }): boolean {
  return classifyNeyoraSubmissionMedia(row) !== null;
}
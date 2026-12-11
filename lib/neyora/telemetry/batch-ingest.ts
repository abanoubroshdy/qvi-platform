import { gunzipSync } from "node:zlib";

export type ParsedTelemetryBatch = {
  lines: string[];
  rawLineCount: number;
};

export function parseGzipTelemetryBatch(
  body: Uint8Array,
  limits: { maxBytes: number; maxLines: number; maxLineBytes: number },
): { ok: true; batch: ParsedTelemetryBatch } | { ok: false; error: string } {
  if (body.byteLength > limits.maxBytes) {
    return { ok: false, error: "Batch exceeds size limit." };
  }
  let text: string;
  try {
    const isGzip = body[0] === 0x1f && body[1] === 0x8b;
    text = isGzip
      ? gunzipSync(Buffer.from(body)).toString("utf8")
      : Buffer.from(body).toString("utf8");
  } catch {
    return { ok: false, error: "Invalid gzip payload." };
  }
  const rawLines = text.split("\n").filter((line) => line.trim().length > 0);
  if (rawLines.length > limits.maxLines) {
    return { ok: false, error: "Too many lines in batch." };
  }
  for (const line of rawLines) {
    const bytes = Buffer.byteLength(line, "utf8");
    if (bytes > limits.maxLineBytes) {
      return { ok: false, error: "Line exceeds size limit." };
    }
  }
  return { ok: true, batch: { lines: rawLines, rawLineCount: rawLines.length } };
}

export function readSchemaVersion(lineText: string): string | null {
  try {
    const parsed = JSON.parse(lineText) as { schema_version?: unknown };
    return typeof parsed.schema_version === "string" ? parsed.schema_version : null;
  } catch {
    return null;
  }
}
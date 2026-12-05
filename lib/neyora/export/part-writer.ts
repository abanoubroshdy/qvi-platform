import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { NEYORA_EXPORT_MAX_PART_BYTES } from "@/lib/neyora/telemetry/constants";
import { putR2TelemetryObject } from "@/lib/r2-presign";
import type { ManifestPart } from "@/lib/neyora/export/types";

export class NdjsonGzipPartWriter {
  private lines: string[] = [];
  private uncompressedBytes = 0;
  private recordCount = 0;

  constructor(
    private readonly recordType: string,
    private readonly r2Prefix: string,
    private startPartIndex: number,
    private readonly parts: ManifestPart[],
    private readonly recordCounts: Record<string, number>,
  ) {}

  private filename(partIndex: number): string {
    const safe = this.recordType.replace(/[^\w.-]+/g, "_");
    return `${safe}.part-${String(partIndex).padStart(3, "0")}.ndjson.gz`;
  }

  async appendLine(json: Record<string, unknown>): Promise<void> {
    const line = JSON.stringify(json);
    const lineBytes = Buffer.byteLength(line, "utf8") + 1;
    if (
      this.lines.length > 0 &&
      this.uncompressedBytes + lineBytes > NEYORA_EXPORT_MAX_PART_BYTES
    ) {
      await this.flushOpenPart();
    }
    this.lines.push(line);
    this.uncompressedBytes += lineBytes;
    this.recordCount += 1;
    this.recordCounts[this.recordType] = (this.recordCounts[this.recordType] ?? 0) + 1;
  }

  async flushOpenPart(): Promise<void> {
    if (this.lines.length === 0) return;
    const ndjson = `${this.lines.join("\n")}\n`;
    const gzip = gzipSync(Buffer.from(ndjson, "utf8"));
    const sha256 = createHash("sha256").update(gzip).digest("hex");
    const partIndex = this.startPartIndex;
    const filename = this.filename(partIndex);
    const key = `${this.r2Prefix}${filename}`;
    await putR2TelemetryObject({
      objectKey: key,
      body: gzip,
      contentType: "application/gzip",
    });
    this.parts.push({
      key,
      filename,
      record_type: this.recordType,
      part_index: partIndex,
      byte_size: gzip.byteLength,
      sha256,
      record_count: this.recordCount,
    });
    this.startPartIndex += 1;
    this.lines = [];
    this.uncompressedBytes = 0;
    this.recordCount = 0;
  }
}
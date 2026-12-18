import { afterEach, describe, expect, it } from "vitest";
import { presignR2PutUrl } from "@/lib/r2-presign";

const ENV_KEYS = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_TELEMETRY_BUCKET"] as const;
const ORIGINAL: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) ORIGINAL[key] = process.env[key];

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (ORIGINAL[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL[key];
  }
});

describe("presignR2PutUrl signed URL shape", () => {
  it("does not include SDK checksum query params and signs content-length and host", async () => {
    process.env.R2_ACCOUNT_ID = "acct";
    process.env.R2_ACCESS_KEY_ID = "key";
    process.env.R2_SECRET_ACCESS_KEY = "secret";
    process.env.R2_TELEMETRY_BUCKET = "telemetry-bucket";

    const url = await presignR2PutUrl({
      objectKey: "training-submissions/lm/2026-11/u/sub.json",
      contentType: "application/json",
      contentLength: 2048,
      expiresInSeconds: 300,
    });

    expect(url).not.toBeNull();
    const parsed = new URL(url!);
    expect(parsed.searchParams.has("x-amz-checksum-crc32")).toBe(false);
    expect(parsed.searchParams.has("x-amz-sdk-checksum-algorithm")).toBe(false);

    const signedHeaders = parsed.searchParams.get("X-Amz-SignedHeaders");
    expect(signedHeaders).toBeTruthy();
    const headerNames = signedHeaders!.split(";").map((h) => h.toLowerCase());
    expect(headerNames).toContain("content-length");
    expect(headerNames).toContain("host");
  });
});
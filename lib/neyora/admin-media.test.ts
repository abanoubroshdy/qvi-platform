import { describe, expect, it } from "vitest";
import { classifyNeyoraSubmissionMedia } from "@/lib/neyora/admin-media";

describe("classifyNeyoraSubmissionMedia", () => {
  it("detects audio by content type", () => {
    expect(
      classifyNeyoraSubmissionMedia({
        content_type: "audio/flac",
        r2_key: "training-submissions/rmvpe/2026-01/u/file.flac",
      }),
    ).toBe("audio");
  });

  it("detects midi by extension", () => {
    expect(
      classifyNeyoraSubmissionMedia({
        content_type: "application/octet-stream",
        r2_key: "training-submissions/lm/2026-01/u/file.mid",
      }),
    ).toBe("midi");
  });
});
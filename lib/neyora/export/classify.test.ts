import { describe, expect, it } from "vitest";
import { classifyTrainingSubmission, isAudioR2Key } from "@/lib/neyora/export/classify";

describe("classifyTrainingSubmission", () => {
  it("honors metadata schema for chat_turn_label.v1", () => {
    expect(
      classifyTrainingSubmission({
        model_target: "lm",
        content_type: "application/x-ndjson",
        metadata: { record_type: "chat_turn_label.v1" },
      }),
    ).toBe("chat_turn_label.v1");
  });

  it("defaults lm uploads to chat_turn.v1", () => {
    expect(
      classifyTrainingSubmission({
        model_target: "lm",
        content_type: "application/x-ndjson",
        metadata: {},
      }),
    ).toBe("chat_turn.v1");
  });

  it("maps composer to correction.v1", () => {
    expect(
      classifyTrainingSubmission({
        model_target: "composer",
        content_type: "application/json",
        metadata: {},
      }),
    ).toBe("correction.v1");
  });
});

describe("isAudioR2Key", () => {
  it("detects rmvpe audio", () => {
    expect(isAudioR2Key("rmvpe")).toBe(true);
    expect(isAudioR2Key("lm")).toBe(false);
  });
});
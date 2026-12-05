import { describe, expect, it } from "vitest";
import { validateClientErrorBody } from "@/lib/neyora/telemetry/client-errors";

describe("validateClientErrorBody", () => {
  it("requires error_code and message", () => {
    expect(validateClientErrorBody({}).ok).toBe(false);
    expect(validateClientErrorBody({ error_code: "x", message: "y" }).ok).toBe(true);
  });

  it("captures stack in details", () => {
    const result = validateClientErrorBody({
      error_code: "crash",
      message: "boom",
      stack: "at main",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.details.stack).toBe("at main");
    }
  });
});
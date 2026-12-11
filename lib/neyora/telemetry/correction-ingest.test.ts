import { describe, expect, it } from "vitest";
import {
  correctionConsentAllowed,
  validateCorrectionV1Line,
} from "@/lib/neyora/telemetry/correction-ingest";
import { NEYORA_TRIAL_TERMS_ALL_DATA_V1 } from "@/lib/neyora/telemetry/constants";

describe("validateCorrectionV1Line", () => {
  it("accepts a minimal valid line", () => {
    const result = validateCorrectionV1Line({
      schema_version: "correction.v1",
      field: "maqam",
      user_value: "rast",
      consent_basis: "paid_opt_in",
      license_mode: "full",
    });
    expect(result.ok).toBe(true);
  });

  it("rejects oversized user_value", () => {
    const result = validateCorrectionV1Line({
      schema_version: "correction.v1",
      field: "root",
      user_value: "x".repeat(65),
      consent_basis: "paid_opt_in",
      license_mode: "full",
    });
    expect(result.ok).toBe(false);
  });
});

describe("correctionConsentAllowed", () => {
  const baseLine = {
    schema_version: "correction.v1" as const,
    field: "degree" as const,
    user_value: "5",
    consent_basis: "paid_opt_in" as const,
    license_mode: "full" as const,
  };

  it("requires paid MIDI consent", () => {
    expect(
      correctionConsentAllowed(baseLine, { correction_midi_consent: true, trial_terms_version: null }, {
        is_trial: false,
      }),
    ).toBe(true);
    expect(
      correctionConsentAllowed(baseLine, { correction_midi_consent: false, trial_terms_version: null }, {
        is_trial: false,
      }),
    ).toBe(false);
  });

  it("requires trial terms for trial_condition", () => {
    expect(
      correctionConsentAllowed(
        { ...baseLine, consent_basis: "trial_condition", license_mode: "trial" },
        { correction_midi_consent: false, trial_terms_version: NEYORA_TRIAL_TERMS_ALL_DATA_V1 },
        { is_trial: true },
      ),
    ).toBe(true);
  });
});
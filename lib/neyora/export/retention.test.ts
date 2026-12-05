import { describe, expect, it } from "vitest";
import {
  computeRawPurgeBefore,
  currentExportPeriodLabel,
  rawRetentionCutoff,
} from "@/lib/neyora/export/retention";

describe("computeRawPurgeBefore", () => {
  it("uses retention only when no export has completed", () => {
    const retention = new Date("2026-01-01T00:00:00.000Z");
    expect(computeRawPurgeBefore({ retentionCutoff: retention, latestReadyCutoffTo: null })).toEqual(retention);
  });

  it("never purges newer than the latest ready export cutoff", () => {
    const retention = new Date("2026-03-01T00:00:00.000Z");
    const latest = new Date("2026-02-15T00:00:00.000Z");
    expect(computeRawPurgeBefore({ retentionCutoff: retention, latestReadyCutoffTo: latest })).toEqual(latest);
  });
});

describe("currentExportPeriodLabel", () => {
  it("formats YYYY-MM in UTC", () => {
    expect(currentExportPeriodLabel(new Date("2026-02-28T00:00:00.000Z"))).toBe("2026-02");
  });
});

describe("rawRetentionCutoff", () => {
  it("is 30 days before now", () => {
    const now = Date.parse("2026-03-30T12:00:00.000Z");
    const cutoff = rawRetentionCutoff(now);
    expect(cutoff.toISOString()).toBe("2026-02-28T12:00:00.000Z");
  });
});
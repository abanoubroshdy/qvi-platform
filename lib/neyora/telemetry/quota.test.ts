import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TELEMETRY_DAILY_UPLOAD_QUOTA } from "@/lib/neyora/telemetry/constants";
import {
  countDailyTelemetryUploads,
  isWithinDailyQuota,
  startOfUtcDayIso,
} from "@/lib/neyora/telemetry/quota";

type EqCall = [column: string, value: unknown];

function mockSubmissionsCountClient(options: {
  count?: number | null;
  error?: { message: string } | null;
}): { client: SupabaseClient; eqCalls: EqCall[]; getGteSince: () => string | null } {
  const eqCalls: EqCall[] = [];
  let gteSince: string | null = null;

  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      eqCalls.push([column, value]);
      return chain;
    },
    gte: (column: string, since: string) => {
      if (column === "created_at") gteSince = since;
      return Promise.resolve({
        count: options.count ?? 0,
        error: options.error ?? null,
      });
    },
  };

  const client = {
    from: (table: string) => {
      if (table !== "neyora_training_submissions") {
        throw new Error(`unexpected table: ${table}`);
      }
      return chain;
    },
  } as unknown as SupabaseClient;

  return { client, eqCalls, getGteSince: () => gteSince };
}

describe("countDailyTelemetryUploads", () => {
  it("counts only completed submissions for the user since UTC midnight", async () => {
    const { client, eqCalls, getGteSince } = mockSubmissionsCountClient({ count: 3 });

    const count = await countDailyTelemetryUploads(client, "user-abc");

    expect(count).toBe(3);
    expect(eqCalls).toEqual([
      ["user_id", "user-abc"],
      ["status", "completed"],
    ]);
    expect(getGteSince()).toBe(startOfUtcDayIso());
  });

  it("does not treat pending or failed rows as quota usage (status filter on query)", async () => {
    const { client, eqCalls } = mockSubmissionsCountClient({ count: 0 });

    await countDailyTelemetryUploads(client, "user-xyz");

    expect(eqCalls).toContainEqual(["status", "completed"]);
    expect(eqCalls.some(([col, val]) => col === "status" && val === "pending")).toBe(false);
  });

  it("fail-closes to quota ceiling when the count query errors", async () => {
    const { client } = mockSubmissionsCountClient({
      count: null,
      error: { message: "db down" },
    });

    const count = await countDailyTelemetryUploads(client, "user-abc");

    expect(count).toBe(TELEMETRY_DAILY_UPLOAD_QUOTA);
  });
});

describe("isWithinDailyQuota", () => {
  it("allows counts below the daily upload ceiling", () => {
    expect(isWithinDailyQuota(0)).toBe(true);
    expect(isWithinDailyQuota(TELEMETRY_DAILY_UPLOAD_QUOTA - 1)).toBe(true);
    expect(isWithinDailyQuota(TELEMETRY_DAILY_UPLOAD_QUOTA)).toBe(false);
  });
});
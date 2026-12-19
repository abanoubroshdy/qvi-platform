import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TELEMETRY_DAILY_UPLOAD_QUOTA } from "@/lib/neyora/telemetry/constants";
import {
  countDailyTelemetryUploads,
  isWithinDailyQuota,
  PENDING_RESERVATION_SECONDS,
  queryDailyTelemetryUploads,
  startOfUtcDayIso,
  utcDayBounds,
} from "@/lib/neyora/telemetry/quota";

type EqCall = [column: string, value: unknown];

function mockSubmissionsCountClient(options: {
  count?: number | null;
  error?: { message: string } | null;
}): {
  client: SupabaseClient;
  eqCalls: EqCall[];
  getGteSince: () => string | null;
  getOrFilter: () => string | null;
  getNeqCalls: () => EqCall[];
  getLtUntil: () => string | null;
} {
  const eqCalls: EqCall[] = [];
  const neqCalls: EqCall[] = [];
  let gteSince: string | null = null;
  let orFilter: string | null = null;
  let ltUntil: string | null = null;

  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      eqCalls.push([column, value]);
      return chain;
    },
    or: (filter: string) => {
      orFilter = filter;
      return chain;
    },
    neq: (column: string, value: unknown) => {
      neqCalls.push([column, value]);
      return chain;
    },
    gte: (column: string, since: string) => {
      if (column === "created_at") gteSince = since;
      return chain;
    },
    lt: (column: string, until: string) => {
      if (column === "created_at") ltUntil = until;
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

  return {
    client,
    eqCalls,
    getGteSince: () => gteSince,
    getOrFilter: () => orFilter,
    getNeqCalls: () => neqCalls,
    getLtUntil: () => ltUntil,
  };
}

describe("countDailyTelemetryUploads", () => {
  it("counts accepted uploads plus recent pending reservations since UTC midnight", async () => {
    const { client, eqCalls, getGteSince, getOrFilter } = mockSubmissionsCountClient({ count: 3 });

    const count = await countDailyTelemetryUploads(client, "user-abc");

    expect(count).toBe(3);
    expect(eqCalls).toEqual([["user_id", "user-abc"]]);
    expect(getOrFilter()).toMatch(/^completed_at\.not\.is\.null,and\(status\.eq\.pending,created_at\.gte\."[^"]+"\)$/);
    expect(getGteSince()).toBe(startOfUtcDayIso());
  });

  it("keeps counting uploads that were completed and later erased (completed_at, not status)", async () => {
    const { client, eqCalls, getOrFilter } = mockSubmissionsCountClient({ count: 0 });

    await countDailyTelemetryUploads(client, "user-xyz");

    expect(eqCalls.some(([col]) => col === "status")).toBe(false);
    expect(getOrFilter()).toContain("completed_at.not.is.null");
  });

  it("pending reservations expire after the presign window plus grace", async () => {
    const before = Date.now();
    const { client, getOrFilter } = mockSubmissionsCountClient({ count: 0 });

    await countDailyTelemetryUploads(client, "user-abc");

    const match = getOrFilter()?.match(/created_at\.gte\."([^"]+)"/);
    expect(match).not.toBeNull();
    const pendingSince = new Date(match![1]).getTime();
    expect(before - pendingSince).toBeGreaterThanOrEqual(PENDING_RESERVATION_SECONDS * 1000 - 1000);
    expect(before - pendingSince).toBeLessThanOrEqual(PENDING_RESERVATION_SECONDS * 1000 + 1000);
  });

  it("recheck mode counts only accepted uploads and skips the row being completed", async () => {
    const { client, getOrFilter, getNeqCalls } = mockSubmissionsCountClient({ count: 5 });

    const count = await countDailyTelemetryUploads(client, "user-abc", {
      includePending: false,
      excludeSubmissionId: "sub-1",
    });

    expect(count).toBe(5);
    expect(getOrFilter()).toBe("completed_at.not.is.null");
    expect(getNeqCalls()).toEqual([["id", "sub-1"]]);
  });

  it("counts the UTC day of dayOf, bounded at both ends", async () => {
    const { client, getGteSince, getLtUntil } = mockSubmissionsCountClient({ count: 0 });

    await countDailyTelemetryUploads(client, "user-abc", {
      includePending: false,
      dayOf: new Date("2026-12-18T23:59:00.000Z"),
    });

    expect(getGteSince()).toBe("2026-12-18T00:00:00.000Z");
    expect(getLtUntil()).toBe("2026-12-19T00:00:00.000Z");
  });

  it("reports a failed query as null instead of a quota breach", async () => {
    const { client } = mockSubmissionsCountClient({
      count: null,
      error: { message: "db down" },
    });

    await expect(queryDailyTelemetryUploads(client, "user-abc")).resolves.toBeNull();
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

describe("utcDayBounds", () => {
  it("returns midnight to midnight in UTC", () => {
    expect(utcDayBounds(new Date("2026-12-19T01:30:00.000Z"))).toEqual({
      start: "2026-12-19T00:00:00.000Z",
      end: "2026-12-20T00:00:00.000Z",
    });
  });
});

describe("isWithinDailyQuota", () => {
  it("allows counts below the daily upload ceiling", () => {
    expect(isWithinDailyQuota(0)).toBe(true);
    expect(isWithinDailyQuota(TELEMETRY_DAILY_UPLOAD_QUOTA - 1)).toBe(true);
    expect(isWithinDailyQuota(TELEMETRY_DAILY_UPLOAD_QUOTA)).toBe(false);
  });
});
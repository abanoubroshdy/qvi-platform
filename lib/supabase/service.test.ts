import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SUPABASE_URL } from "@/lib/supabase/config";

const { createClientMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(() => ({})),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: createClientMock,
}));

import { createServiceSupabaseClient } from "@/lib/supabase/service";

afterEach(() => {
  createClientMock.mockClear();
});

describe("createServiceSupabaseClient", () => {
  it("passes a no-store fetch to supabase-js", () => {
    const serviceKey = "sb_secret_test_service_key";
    const client = createServiceSupabaseClient({
      NEXT_PUBLIC_SUPABASE_URL: DEFAULT_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_anon",
      SUPABASE_SECRET_KEY: serviceKey,
    });

    expect(client).not.toBeNull();
    expect(createClientMock).toHaveBeenCalledTimes(1);
    const options = createClientMock.mock.calls[0][2] as {
      global?: { fetch?: (input: RequestInfo, init?: RequestInit) => Promise<Response> };
    };
    const customFetch = options.global?.fetch;
    expect(customFetch).toBeTypeOf("function");

    const baseFetch = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", baseFetch);

    void customFetch?.("https://example.test/rest/v1/license_releases", {
      method: "GET",
      headers: { apikey: "x" },
    });

    expect(baseFetch).toHaveBeenCalledWith(
      "https://example.test/rest/v1/license_releases",
      expect.objectContaining({ method: "GET", cache: "no-store" }),
    );
  });
});
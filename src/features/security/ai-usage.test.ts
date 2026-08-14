import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  subscription: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env-server", () => ({
  serverEnv: {
    aiProtectionMode: () => "normal",
    premiumRecipeAiDailyLimit: () => 80,
    premiumRecipeAiStrictDailyLimit: () => 20,
  },
}));
vi.mock("@/lib/supabase-admin", () => ({
  getSupabaseServiceRoleClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: mocks.subscription }),
      }),
    }),
    rpc: mocks.rpc,
  }),
}));

import { consumeAiUsage } from "@/features/security/ai-usage";

describe("social import quota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.subscription.mockResolvedValue({ data: null });
  });

  it("applies the free limit of three imports per month", async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ allowed: true, used: 1, remaining: 2, event_id: "event-1" }],
      error: null,
    });

    await expect(
      consumeAiUsage({
        userId: "user-1",
        bucket: "social_import",
        feature: "social_import",
        inputMode: "audio",
      }),
    ).resolves.toMatchObject({ limit: 3, used: 1, remaining: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith(
      "consume_ai_usage_event",
      expect.objectContaining({ p_bucket: "social_import", p_limit: 3 }),
    );
  });

  it("returns a specific quota error after the third free import", async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ allowed: false, used: 3, remaining: 0, event_id: null }],
      error: null,
    });

    await expect(
      consumeAiUsage({
        userId: "user-1",
        bucket: "social_import",
        feature: "social_import",
        inputMode: "audio",
      }),
    ).rejects.toThrow("limite de 3 importações");
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

async function loadPublicEnv() {
  vi.resetModules();
  return (await import("@/lib/env-public")).publicEnv;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("public feature flags", () => {
  it("enables video import and pantry when production variables are absent", async () => {
    vi.stubEnv("NEXT_PUBLIC_SOCIAL_IMPORT_ENABLED", "");
    vi.stubEnv("NEXT_PUBLIC_PANTRY_ENABLED", "");

    const env = await loadPublicEnv();

    expect(env.socialImportEnabled).toBe(true);
    expect(env.pantryEnabled).toBe(true);
  });

  it("still supports an explicit rollback", async () => {
    vi.stubEnv("NEXT_PUBLIC_SOCIAL_IMPORT_ENABLED", "false");
    vi.stubEnv("NEXT_PUBLIC_PANTRY_ENABLED", "off");

    const env = await loadPublicEnv();

    expect(env.socialImportEnabled).toBe(false);
    expect(env.pantryEnabled).toBe(false);
  });
});

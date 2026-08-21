import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  supadataApiKey: vi.fn(() => "test-key"),
  supadataTimeoutMs: vi.fn(() => 15_000),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env-server", () => ({ serverEnv: mocks }));

import {
  extractRecipeContextFromSocialVideoMetadata,
  SocialVideoTranscriptError,
  transcribeSocialVideoUrl,
} from "@/features/recipes/social-video-transcript";

describe("transcribeSocialVideoUrl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.supadataApiKey.mockReturnValue("test-key");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("returns a plain-text transcript from the provider", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: "Misture os ovos com a farinha e asse até o bolo ficar pronto.",
          lang: "pt",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeSocialVideoUrl("https://youtu.be/abc123")).resolves.toContain("Misture os ovos");
    const requestedUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestedUrl.hostname).toBe("api.supadata.ai");
    expect(requestedUrl.searchParams.get("mode")).toBe("auto");
  });

  it("joins timestamped transcript chunks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ content: [{ text: "Corte a cebola." }, { text: "Refogue bem." }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(transcribeSocialVideoUrl("https://instagram.com/reel/ABC123")).resolves.toBe(
      "Corte a cebola. Refogue bem.",
    );
  });

  it("uses a complete public post description before asking for a transcript", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          title: "Bolo de cenoura fácil",
          description:
            "Ingredientes: 2 cenouras, 3 ovos e 2 xícaras de farinha. Bata tudo, asse por 35 minutos e sirva.",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      extractRecipeContextFromSocialVideoMetadata("https://www.youtube.com/shorts/abc123"),
    ).resolves.toContain("2 cenouras");
    const requestedUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestedUrl.pathname).toBe("/v1/metadata");
  });

  it("ignores a public description that is not a recipe", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ title: "Veja até o fim", description: "Curta e siga para mais vídeos." }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        ),
    );

    await expect(
      extractRecipeContextFromSocialVideoMetadata("https://www.instagram.com/reel/ABC123"),
    ).resolves.toBeNull();
  });

  it("maps private or restricted videos to a validation failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 404 })));
    await expect(transcribeSocialVideoUrl("https://instagram.com/reel/private")).rejects.toMatchObject({
      status: 422,
    } satisfies Partial<SocialVideoTranscriptError>);
  });

  it("fails safely when the server key is absent", async () => {
    mocks.supadataApiKey.mockReturnValue("");
    await expect(transcribeSocialVideoUrl("https://youtu.be/abc123")).rejects.toMatchObject({ status: 503 });
  });
});

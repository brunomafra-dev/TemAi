import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(() => true),
  verify: vi.fn(),
  upload: vi.fn(),
  getPublicUrl: vi.fn(),
  safeUrl: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env-server", () => ({
  serverEnv: {
    aiImageGenerationEnabled: mocks.enabled,
    openaiApiKey: () => "test-key",
    openaiImageModel: () => "gpt-image-2",
    openaiImportModel: () => "test-vision-model",
    openaiTimeoutMs: () => 10_000,
  },
}));
vi.mock("@/features/recipes/openai-generator", () => ({ callOpenAiJson: mocks.verify }));
vi.mock("@/features/security/url-guard", () => ({ assertSafeExternalHttpUrl: mocks.safeUrl }));
vi.mock("@/lib/supabase-admin", () => ({
  getSupabaseServiceRoleClient: () => ({
    storage: {
      from: () => ({ upload: mocks.upload, getPublicUrl: mocks.getPublicUrl }),
    },
  }),
}));

import { copyLicensedRecipeImage, generateAndStoreRecipeImage } from "@/features/recipes/ai-image";

function generatedImageResponse(status = 200): Response {
  return Response.json(
    status === 200 ? { data: [{ b64_json: Buffer.from("fake-webp").toString("base64") }] } : { error: {} },
    { status },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.enabled.mockReturnValue(true);
  mocks.upload.mockResolvedValue({ error: null });
  mocks.getPublicUrl.mockReturnValue({ data: { publicUrl: "https://storage.test/recipe.webp" } });
});

describe("generateAndStoreRecipeImage", () => {
  it("uses the local placeholder when generation is disabled", async () => {
    mocks.enabled.mockReturnValue(false);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateAndStoreRecipeImage({ recipeKey: "bolo", title: "Bolo", ingredients: ["farinha"] }),
    ).resolves.toMatchObject({ imageUrl: "/icon.png", imageKind: "placeholder" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([429, 400])("falls back safely when the image API returns %s", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(generatedImageResponse(status)));

    await expect(
      generateAndStoreRecipeImage({ recipeKey: "bolo", title: "Bolo", ingredients: ["farinha"] }),
    ).resolves.toMatchObject({ imageUrl: "/icon.png", imageKind: "placeholder" });
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("generates twice after low confidence and then uses the placeholder", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(generatedImageResponse()));
    vi.stubGlobal("fetch", fetchMock);
    mocks.verify.mockResolvedValueOnce({ confidence: 0.42 }).mockResolvedValueOnce({ confidence: 0.79 });

    await expect(
      generateAndStoreRecipeImage({
        recipeKey: "avocado-toast",
        title: "Avocado Toast",
        ingredients: ["abacate", "pão"],
      }),
    ).resolves.toMatchObject({ imageUrl: "/icon.png", imageKind: "placeholder" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("stores the second image when its confidence reaches 0.8", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(generatedImageResponse()));
    vi.stubGlobal("fetch", fetchMock);
    mocks.verify.mockResolvedValueOnce({ confidence: 0.5 }).mockResolvedValueOnce({ confidence: 0.8 });

    await expect(
      generateAndStoreRecipeImage({ recipeKey: "sopa", title: "Sopa", ingredients: ["legumes"] }),
    ).resolves.toMatchObject({
      imageUrl: "https://storage.test/recipe.webp",
      imageKind: "ai_generated",
      confidence: 0.8,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.upload).toHaveBeenCalledOnce();
  });

  it("uses the placeholder after a timeout or network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));

    await expect(
      generateAndStoreRecipeImage({ recipeKey: "massa", title: "Massa", ingredients: ["tomate"] }),
    ).resolves.toMatchObject({ imageUrl: "/icon.png", imageKind: "placeholder" });
  });
});

describe("copyLicensedRecipeImage", () => {
  it("rejects a response whose MIME is not an image", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("not an image", { headers: { "content-type": "text/html" } })),
    );

    await expect(
      copyLicensedRecipeImage({ recipeKey: "licenciada", sourceUrl: "https://example.com/photo" }),
    ).rejects.toThrow("MIME");
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});

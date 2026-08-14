import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ callOpenAiJson: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/features/recipes/openai-generator", () => ({ callOpenAiJson: mocks.callOpenAiJson }));
vi.mock("@/lib/env-server", () => ({
  serverEnv: { openaiImportModel: () => "test-import-model" },
}));

import { structureRecipeImportWithOpenAi } from "@/features/recipes/social-import";

describe("structureRecipeImportWithOpenAi", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects an empty or very short transcript before calling AI", async () => {
    await expect(structureRecipeImportWithOpenAi("som de fundo", "user-1")).rejects.toThrow("vazia ou curta");
    expect(mocks.callOpenAiJson).not.toHaveBeenCalled();
  });

  it("keeps AI-completed fields highlighted for explicit review", async () => {
    mocks.callOpenAiJson.mockResolvedValue({
      title: "Sopa de legumes",
      description: "Receita do vídeo",
      category: "principais",
      ingredients: ["2 cenouras", "1 litro de água"],
      steps: ["Cozinhe os legumes", "Bata e sirva"],
      prepMinutes: 30,
      servings: 4,
      estimatedFields: ["prepMinutes", "servings"],
      confidence: 0.86,
    });

    await expect(
      structureRecipeImportWithOpenAi(
        "Primeiro corte as cenouras, cozinhe tudo em água e depois bata para servir.",
        "user-1",
      ),
    ).resolves.toMatchObject({
      estimatedFields: ["prepMinutes", "servings"],
      state: "review",
      sourceType: "uploaded_video",
    });
  });
});

import { describe, expect, it } from "vitest";
import { extractRecipeContextFromShare } from "@/features/recipes/shared-recipe-context";

describe("extractRecipeContextFromShare", () => {
  it("uses a complete recipe description before requesting a transcript", () => {
    expect(
      extractRecipeContextFromShare({
        title: "Bolo rápido",
        text: "Ingredientes: 2 ovos, 2 xícaras de farinha e 1 xícara de leite. Misture tudo, asse por 35 minutos e sirva.",
      }),
    ).toContain("2 xícaras de farinha");
  });

  it("removes the social URL from the recipe context", () => {
    const context = extractRecipeContextFromShare({
      text: "Receita: use 2 ovos e 2 xícaras de farinha. Misture bem, asse por 30 minutos e sirva. https://youtu.be/abc123",
    });
    expect(context).not.toContain("https://");
  });

  it("rejects a short promotional caption", () => {
    expect(
      extractRecipeContextFromShare({
        title: "A melhor receita do mundo",
        text: "Curta e siga para mais vídeos! https://instagram.com/reel/ABC123",
      }),
    ).toBeNull();
  });

  it("recognizes an ingredient list even when the caption omits quantities", () => {
    expect(
      extractRecipeContextFromShare({
        text: "Ingredientes: banana, aveia, cacau e leite. Modo de preparo no vídeo.",
      }),
    ).toContain("banana, aveia");
  });
});

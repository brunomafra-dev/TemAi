import type { Recipe } from "@/features/recipes/types";

const RECIPE_BRAND_PLACEHOLDER_SRC = "/icon.png";

export function getRecipeImageFallback(recipe: Pick<Recipe, "title" | "category" | "ingredients">): string {
  void recipe;
  return RECIPE_BRAND_PLACEHOLDER_SRC;
}

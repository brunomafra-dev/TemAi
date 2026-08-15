export type InputMode = "text" | "audio" | "photo";
export type RecipeSuggestionFilter = "all" | "meal" | "fit" | "vegetarian" | "dessert" | "drink";
export type CookingEquipment = "stove" | "oven" | "air_fryer" | "microwave" | "blender";
export type RecipeDifficulty = "Fácil" | "Médio" | "Avançado";
export type LibraryCategory =
  "principais" | "veggie" | "massas" | "kids" | "sobremesas" | "bebidas" | "lanches";

export type RecipeOrigin = "ai" | "library" | "manual";
export type RecipeRightsBasis =
  "temai_original" | "written_license" | "open_license" | "user_grant" | "unknown";
export type RecipeRightsStatus = "cleared" | "review" | "legacy_transition" | "blocked";
export type RecipeImageKind = "owned" | "licensed" | "ai_generated" | "placeholder";
export type RecipeImportState =
  "uploading" | "uploaded" | "processing" | "review" | "saved" | "failed" | "deleted";
export type RecipeImportSourceType = "uploaded_video" | "shared_link";

export interface NutritionEstimate {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  perServing: boolean;
  disclaimer: string;
}

export interface RecipeSuggestion {
  id: string;
  title: string;
  description: string;
  matchedIngredients: string[];
  missingIngredients: string[];
}

export interface Recipe {
  id: string;
  title: string;
  description: string;
  category?: LibraryCategory;
  ingredients: string[];
  steps: string[];
  prepMinutes: number;
  servings: number;
  difficulty?: RecipeDifficulty;
  imageUrl?: string;
  sourceUrl?: string;
  attribution?: string;
  imageKind?: RecipeImageKind;
  imageLabel?: string;
  nutrition?: NutritionEstimate;
  sourceLabel: string;
  origin: RecipeOrigin;
}

export interface RecipeImportDraft {
  title: string;
  description: string;
  category: LibraryCategory;
  ingredients: string[];
  steps: string[];
  prepMinutes: number;
  servings: number;
  estimatedFields: Array<
    "title" | "description" | "category" | "ingredients" | "steps" | "prepMinutes" | "servings"
  >;
  confidence: number;
  sourceType: RecipeImportSourceType;
  state: RecipeImportState;
}

export interface SavedRecipeRef {
  recipeId: string;
  sourceOrigin: Exclude<RecipeOrigin, "manual">;
  savedAt: string;
  title?: string;
  description?: string;
  imageUrl?: string;
  sourceLabel?: string;
  recipeSnapshot?: Recipe;
  ingredientsSnapshot?: string[];
  generationId?: string;
  sourceSuggestionId?: string;
  cookingEquipment?: CookingEquipment[];
}

export interface SuggestionsResponse {
  suggestions: RecipeSuggestion[];
  alsoCanMake: RecipeSuggestion[];
  normalizedIngredients: string[];
  generationId?: string;
  dedupeNotice?: string;
}

export interface SuggestionRequestBody {
  ingredientsText: string;
  inputMode: InputMode;
  file?: File;
  recipeFilter?: RecipeSuggestionFilter;
  cookingEquipment?: CookingEquipment[];
  excludedSuggestionTitles?: string[];
}

export interface FullRecipeRequestBody {
  suggestionId: string;
  suggestionTitle?: string;
  ingredients: string[];
  includeNutrition?: boolean;
  recipeFilter?: RecipeSuggestionFilter;
  cookingEquipment?: CookingEquipment[];
  generationId?: string;
}

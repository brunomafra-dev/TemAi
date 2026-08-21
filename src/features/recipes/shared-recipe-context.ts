const COOKING_VERBS = [
  "adicione",
  "asse",
  "bata",
  "cozinhe",
  "corte",
  "deixe",
  "misture",
  "refogue",
  "sirva",
  "tempere",
];

const RECIPE_HINTS = [
  "ingrediente",
  "modo de preparo",
  "receita",
  "colher",
  "xicara",
  "xícara",
  "grama",
  "forno",
  "panela",
];

function normalizeSharedText(value: string): string {
  return value
    .replace(/https?:\/\/[^\s<>"']+/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function distinctMatches(value: string, candidates: string[]): number {
  return candidates.reduce((total, candidate) => total + (value.includes(candidate) ? 1 : 0), 0);
}

export function extractRecipeContextFromShare(params: {
  title?: string | null;
  text?: string | null;
}): string | null {
  const title = normalizeSharedText(params.title || "").slice(0, 300);
  const text = normalizeSharedText(params.text || "").slice(0, 12_000);
  const combined = [title, text].filter(Boolean).join("\n\n");
  if (combined.length < 50) return null;

  const normalized = combined.toLocaleLowerCase("pt-BR");
  const quantityMatches = normalized.match(
    /\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|xícaras?|xicaras?|colheres?|copos?|unidades?|ovos?)\b/g,
  );
  const verbs = distinctMatches(normalized, COOKING_VERBS);
  const hints = distinctMatches(normalized, RECIPE_HINTS);
  const hasIngredientList =
    normalized.includes("ingredientes") && (normalized.match(/[,;\n]/g)?.length || 0) >= 2;
  if (combined.length < 80 && !hasIngredientList) return null;
  const looksLikeRecipe =
    (quantityMatches?.length || 0) >= 2 || (verbs >= 2 && hints >= 1) || hasIngredientList;

  return looksLikeRecipe ? combined : null;
}

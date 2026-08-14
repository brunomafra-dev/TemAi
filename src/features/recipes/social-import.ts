import "server-only";
import { callOpenAiJson } from "@/features/recipes/openai-generator";
import { normalizeRecipeImportDraft } from "@/features/recipes/recipe-import-validation";
import type { RecipeImportDraft } from "@/features/recipes/types";
import { serverEnv } from "@/lib/env-server";

export async function structureRecipeImportWithOpenAi(
  transcript: string,
  userId: string,
): Promise<RecipeImportDraft> {
  const normalizedTranscript = transcript.trim();
  if (normalizedTranscript.length < 20) {
    throw new Error("A transcrição está vazia ou curta demais para formar uma receita.");
  }

  const parsed = await callOpenAiJson({
    model: serverEnv.openaiImportModel(),
    maxOutputTokens: 2200,
    telemetry: {
      userId,
      route: "recipe-imports-process",
      operation: "social_import_structure",
      feature: "social_import",
      inputMode: "audio",
    },
    prompt: `
Você estrutura receitas em português brasileiro a partir da fala do próprio arquivo enviado pelo usuário.
Não reproduza bordões, nomes de perfis, chamadas comerciais nem marcas. Preserve somente informações culinárias.
Complete com estimativas culinárias razoáveis quando um dado indispensável estiver ausente, mas liste cada campo
completado em estimatedFields. Não invente ingredientes centrais que mudem o prato.

Transcrição:
${normalizedTranscript.slice(0, 50_000)}

Retorne apenas JSON válido neste formato:
{
  "title": "",
  "description": "",
  "category": "principais|veggie|massas|kids|sobremesas|bebidas|lanches",
  "ingredients": ["quantidade + ingrediente"],
  "steps": ["passo completo"],
  "prepMinutes": 30,
  "servings": 2,
  "estimatedFields": ["prepMinutes"],
  "confidence": 0.85
}
`,
  });

  return normalizeRecipeImportDraft(parsed);
}

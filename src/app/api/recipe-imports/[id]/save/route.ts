import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { generateAndStoreRecipeImage } from "@/features/recipes/ai-image";
import { getOwnedRecipeImportJob } from "@/features/recipes/recipe-import-jobs";
import { normalizeRecipeImportDraft } from "@/features/recipes/recipe-import-validation";
import type { Recipe } from "@/features/recipes/types";
import { requireAuthUserId } from "@/features/security/auth-user";
import { serverEnv } from "@/lib/env-server";
import {
  InputValidationError,
  parseJsonObjectBody,
  readOptionalBoolean,
  validationErrorResponse,
} from "@/lib/input-validation";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    if (!serverEnv.socialImportEnabled()) {
      return NextResponse.json({ message: "Importação por vídeo ainda não está ativa." }, { status: 404 });
    }
    const userId = await requireAuthUserId(request);
    if (!userId) return NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 });
    const job = await getOwnedRecipeImportJob(userId, (await context.params).id);
    if (!job) return NextResponse.json({ message: "Importação não encontrada." }, { status: 404 });
    if (job.status === "saved") {
      return NextResponse.json({ ok: true, recipeId: job.saved_recipe_id, alreadySaved: true });
    }
    if (job.status !== "review" || !job.draft) {
      return NextResponse.json({ message: "Processe o arquivo antes de salvar." }, { status: 409 });
    }

    const payload = await parseJsonObjectBody(request, {
      maxBytes: 64 * 1024,
      allowedKeys: ["draft", "reviewConfirmed"],
    });
    if (!readOptionalBoolean(payload, "reviewConfirmed")) {
      throw new InputValidationError("Revise e confirme todos os campos, inclusive as estimativas.");
    }
    const draft = normalizeRecipeImportDraft(payload.draft || job.draft, job.source_type);
    const recipeId = randomUUID();
    const image = await generateAndStoreRecipeImage({
      recipeKey: recipeId,
      title: draft.title,
      ingredients: draft.ingredients,
    });
    const now = new Date().toISOString();
    const supabase = getSupabaseServiceRoleClient();
    const { error } = await supabase.from("user_recipes").insert({
      id: recipeId,
      user_id: userId,
      title: draft.title,
      description: draft.description,
      category: draft.category,
      ingredients: draft.ingredients,
      steps: draft.steps,
      prep_minutes: draft.prepMinutes,
      servings: draft.servings,
      image_url: image.imageUrl,
      image_kind: image.imageKind,
      image_label: image.imageLabel,
      source_type: "video_import",
      rights_confirmed_at: job.rights_confirmed_at,
      import_job_id: job.id,
    });
    if (error) throw new Error("Não foi possível salvar a receita privada.");

    await supabase
      .from("recipe_import_jobs")
      .update({
        status: "saved",
        saved_recipe_id: recipeId,
        review_confirmed_at: now,
        transcript: null,
        draft: null,
      })
      .eq("id", job.id)
      .eq("user_id", userId);
    if (job.storage_path) await supabase.storage.from("recipe-imports").remove([job.storage_path]);

    const recipe: Recipe = {
      id: recipeId,
      title: draft.title,
      description: draft.description,
      category: draft.category,
      ingredients: draft.ingredients,
      steps: draft.steps,
      prepMinutes: draft.prepMinutes,
      servings: draft.servings,
      imageUrl: image.imageUrl,
      imageKind: image.imageKind,
      imageLabel: image.imageLabel,
      sourceUrl: job.source_url || undefined,
      sourceLabel: job.source_type === "shared_link" ? "Importação por link" : "Importação por vídeo",
      origin: "manual",
    };
    return NextResponse.json({ ok: true, recipeId, recipe });
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Não foi possível salvar a receita." },
      { status: 500 },
    );
  }
}

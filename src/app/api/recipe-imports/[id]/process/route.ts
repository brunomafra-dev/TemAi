import { NextResponse } from "next/server";
import { transcribeAudioWithOpenAi } from "@/features/recipes/openai-generator";
import { getOwnedRecipeImportJob } from "@/features/recipes/recipe-import-jobs";
import {
  hasExpectedRecipeImportSignature,
  RECIPE_IMPORT_MAX_BYTES,
} from "@/features/recipes/recipe-import-validation";
import { structureRecipeImportWithOpenAi } from "@/features/recipes/social-import";
import { extractRecipeContextFromShare } from "@/features/recipes/shared-recipe-context";
import {
  extractRecipeContextFromSocialVideoMetadata,
  isSocialVideoTranscriptError,
  transcribeSocialVideoUrl,
} from "@/features/recipes/social-video-transcript";
import { aiUsageErrorResponse, consumeAiUsage, refundAiUsageEvent } from "@/features/security/ai-usage";
import { requireAuthUserId } from "@/features/security/auth-user";
import { serverEnv } from "@/lib/env-server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  let usageEventId: string | undefined;
  let userId = "";
  let jobId = "";
  try {
    if (!serverEnv.socialImportEnabled()) {
      return NextResponse.json({ message: "Importação por vídeo ainda não está ativa." }, { status: 404 });
    }
    userId = (await requireAuthUserId(request)) || "";
    if (!userId) return NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 });
    jobId = (await context.params).id;
    const job = await getOwnedRecipeImportJob(userId, jobId);
    if (!job) return NextResponse.json({ message: "Importação não encontrada." }, { status: 404 });
    if (job.status === "review" || job.status === "saved") {
      return NextResponse.json({ id: job.id, status: job.status, draft: job.draft });
    }
    if (!["uploading", "uploaded", "failed"].includes(job.status)) {
      return NextResponse.json(
        { message: "Esta importação não pode ser processada agora." },
        { status: 409 },
      );
    }

    const supabase = getSupabaseServiceRoleClient();
    const usage = await consumeAiUsage({
      userId,
      bucket: "social_import",
      feature: "social_import",
      inputMode: "audio",
    });
    usageEventId = usage.eventId;
    await supabase
      .from("recipe_import_jobs")
      .update({ status: "processing", usage_event_id: usage.eventId, error_message: null })
      .eq("id", job.id)
      .eq("user_id", userId);

    let sourceContent: string;
    let contentKind: "transcript" | "shared_description" = "transcript";
    if (job.source_type === "shared_link") {
      if (!job.source_url) throw new Error("O link desta importação está ausente.");
      const sharedRecipeContext = extractRecipeContextFromShare({
        title: job.shared_title,
        text: job.shared_text,
      });
      if (sharedRecipeContext) {
        sourceContent = sharedRecipeContext;
        contentKind = "shared_description";
      } else {
        const metadataRecipeContext = await extractRecipeContextFromSocialVideoMetadata(job.source_url);
        if (metadataRecipeContext) {
          sourceContent = metadataRecipeContext;
          contentKind = "shared_description";
        } else {
          sourceContent = await transcribeSocialVideoUrl(job.source_url);
        }
      }
    } else {
      if (!job.storage_path || !job.original_filename || !job.mime_type) {
        throw new Error("Os dados do arquivo enviado estão incompletos.");
      }
      const download = await supabase.storage.from("recipe-imports").download(job.storage_path);
      if (download.error || !download.data) throw new Error("O upload não foi concluído ou já expirou.");
      if (download.data.size <= 0 || download.data.size > RECIPE_IMPORT_MAX_BYTES) {
        throw new Error("O arquivo armazenado está vazio ou excede 25 MB.");
      }
      const signature = new Uint8Array(await download.data.slice(0, 16).arrayBuffer());
      if (!hasExpectedRecipeImportSignature(signature, job.mime_type)) {
        throw new Error("O conteúdo do arquivo não corresponde ao formato informado.");
      }
      const file = new File([download.data], job.original_filename, { type: job.mime_type });
      sourceContent = await transcribeAudioWithOpenAi(file, {
        userId,
        inputMode: "audio",
        route: "recipe-imports-process",
        feature: "social_import",
      });
    }
    const draft = await structureRecipeImportWithOpenAi(sourceContent, userId, {
      sourceType: job.source_type,
      contentKind,
    });

    const { error: updateError } = await supabase
      .from("recipe_import_jobs")
      .update({
        status: "review",
        transcript: null,
        draft,
        estimated_fields: draft.estimatedFields,
        confidence: draft.confidence,
        retry_until: null,
      })
      .eq("id", job.id)
      .eq("user_id", userId);
    if (updateError) throw new Error("Não foi possível salvar o rascunho.");
    if (job.storage_path) await supabase.storage.from("recipe-imports").remove([job.storage_path]);
    return NextResponse.json({ id: job.id, status: "review", draft, remaining: usage.remaining });
  } catch (error) {
    const usageResponse = aiUsageErrorResponse(error);
    if (usageResponse) return usageResponse;
    if (userId && usageEventId) await refundAiUsageEvent(userId, usageEventId);
    if (userId && jobId) {
      const supabase = getSupabaseServiceRoleClient();
      const retryUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      await supabase
        .from("recipe_import_jobs")
        .update({
          status: "failed",
          usage_event_id: null,
          error_message: error instanceof Error ? error.message.slice(0, 500) : "Falha no processamento.",
          retry_until: retryUntil,
        })
        .eq("id", jobId)
        .eq("user_id", userId);
    }
    const status = isSocialVideoTranscriptError(error) ? error.status : 502;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Falha ao processar a receita." },
      { status },
    );
  }
}

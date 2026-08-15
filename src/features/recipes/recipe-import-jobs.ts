import "server-only";
import type { RecipeImportDraft, RecipeImportSourceType, RecipeImportState } from "@/features/recipes/types";
import type { SocialVideoPlatform } from "@/features/recipes/social-video-url";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export type RecipeImportJobRow = {
  id: string;
  user_id: string;
  status: RecipeImportState;
  source_type: RecipeImportSourceType;
  source_url: string | null;
  source_platform: SocialVideoPlatform | null;
  shared_title: string | null;
  shared_text: string | null;
  storage_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  file_size: number | null;
  rights_confirmed_at: string;
  draft: RecipeImportDraft | null;
  estimated_fields: string[];
  confidence: number | null;
  usage_event_id: string | null;
  saved_recipe_id: string | null;
  error_message: string | null;
  retry_until: string | null;
  expires_at: string;
  created_at: string;
};

export async function getOwnedRecipeImportJob(
  userId: string,
  jobId: string,
): Promise<RecipeImportJobRow | null> {
  const supabase = getSupabaseServiceRoleClient();
  const { data, error } = await supabase
    .from("recipe_import_jobs")
    .select(
      "id,user_id,status,source_type,source_url,source_platform,shared_title,shared_text,storage_path,original_filename,mime_type,file_size,rights_confirmed_at,draft,estimated_fields,confidence,usage_event_id,saved_recipe_id,error_message,retry_until,expires_at,created_at",
    )
    .eq("id", jobId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível carregar a importação.");
  return (data as RecipeImportJobRow | null) || null;
}

export function recipeImportJobView(job: RecipeImportJobRow) {
  return {
    id: job.id,
    status: job.status,
    sourceType: job.source_type,
    sourceUrl: job.source_url,
    sourcePlatform: job.source_platform,
    fileName: job.original_filename,
    mimeType: job.mime_type,
    fileSize: job.file_size === null ? null : Number(job.file_size),
    draft: job.draft,
    estimatedFields: job.estimated_fields || [],
    confidence: job.confidence === null ? null : Number(job.confidence),
    savedRecipeId: job.saved_recipe_id,
    errorMessage: job.error_message,
    retryUntil: job.retry_until,
    expiresAt: job.expires_at,
    createdAt: job.created_at,
  };
}

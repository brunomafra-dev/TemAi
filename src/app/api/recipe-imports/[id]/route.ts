import { NextResponse } from "next/server";
import { getOwnedRecipeImportJob, recipeImportJobView } from "@/features/recipes/recipe-import-jobs";
import { requireAuthUserId } from "@/features/security/auth-user";
import { serverEnv } from "@/lib/env-server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";

async function authenticate(request: Request) {
  if (!serverEnv.socialImportEnabled()) {
    return {
      response: NextResponse.json({ message: "Importação por vídeo ainda não está ativa." }, { status: 404 }),
    };
  }
  const userId = await requireAuthUserId(request);
  if (!userId) return { response: NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 }) };
  return { userId };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticate(request);
    if (auth.response) return auth.response;
    const job = await getOwnedRecipeImportJob(auth.userId!, (await context.params).id);
    if (!job) return NextResponse.json({ message: "Importação não encontrada." }, { status: 404 });
    return NextResponse.json({ job: recipeImportJobView(job) });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Não foi possível carregar a importação." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticate(request);
    if (auth.response) return auth.response;
    const job = await getOwnedRecipeImportJob(auth.userId!, (await context.params).id);
    if (!job) return NextResponse.json({ ok: true });
    const supabase = getSupabaseServiceRoleClient();
    if (job.storage_path) await supabase.storage.from("recipe-imports").remove([job.storage_path]);
    const { error } = await supabase
      .from("recipe_import_jobs")
      .update({ status: "deleted", transcript: null, draft: null, error_message: null })
      .eq("id", job.id)
      .eq("user_id", auth.userId!);
    if (error) throw new Error("Não foi possível excluir a importação.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Não foi possível excluir a importação." },
      { status: 500 },
    );
  }
}

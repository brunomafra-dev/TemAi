import { NextResponse } from "next/server";
import { requireAuthUserId } from "@/features/security/auth-user";
import type { LibraryCategory, Recipe } from "@/features/recipes/types";
import { parseJsonObjectBody, readRequiredString, validationErrorResponse } from "@/lib/input-validation";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export async function GET(request: Request) {
  const userId = await requireAuthUserId(request);
  if (!userId) return NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 });
  const supabase = getSupabaseServiceRoleClient();
  const { data, error } = await supabase
    .from("user_recipes")
    .select(
      "id,title,description,category,ingredients,steps,prep_minutes,servings,image_url,image_kind,image_label,source_type",
    )
    .eq("user_id", userId)
    .eq("is_archived", false)
    .order("created_at", { ascending: false });
  if (error)
    return NextResponse.json({ message: "Não foi possível carregar suas receitas." }, { status: 500 });
  const recipes: Recipe[] = (data || []).map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    category: (row.category || "principais") as LibraryCategory,
    ingredients: row.ingredients || [],
    steps: row.steps || [],
    prepMinutes: row.prep_minutes,
    servings: row.servings,
    imageUrl: row.image_url || "/icon.png",
    imageKind: row.image_kind || "placeholder",
    imageLabel: row.image_label || "Imagem ilustrativa",
    sourceLabel: row.source_type === "video_import" ? "Importação por vídeo" : "Criada por você",
    origin: "manual",
  }));
  return NextResponse.json({ recipes });
}

export async function DELETE(request: Request) {
  try {
    const userId = await requireAuthUserId(request);
    if (!userId) return NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 });
    const payload = await parseJsonObjectBody(request, { maxBytes: 2048, allowedKeys: ["id"] });
    const id = readRequiredString(payload, "id", { fieldName: "Receita", minLength: 1, maxLength: 160 });
    const supabase = getSupabaseServiceRoleClient();
    const { error } = await supabase
      .from("user_recipes")
      .update({ is_archived: true })
      .eq("id", id)
      .eq("user_id", userId);
    if (error) throw new Error("Não foi possível remover a receita.");
    return NextResponse.json({ ok: true });
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Falha ao remover." },
      { status: 500 },
    );
  }
}

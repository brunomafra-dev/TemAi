import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { validateSocialVideoUrl } from "@/features/recipes/social-video-url";
import { consumeAuthRateLimit } from "@/features/security/auth-rate-limit";
import { rateLimitResponse, requireAuthUserId } from "@/features/security/auth-user";
import { serverEnv } from "@/lib/env-server";
import {
  InputValidationError,
  parseJsonObjectBody,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
  validationErrorResponse,
} from "@/lib/input-validation";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    if (!serverEnv.socialImportEnabled()) {
      return NextResponse.json({ message: "Importação por vídeo ainda não está ativa." }, { status: 404 });
    }
    const userId = await requireAuthUserId(request);
    if (!userId) return NextResponse.json({ message: "Sessão obrigatória." }, { status: 401 });
    const rateLimit = await consumeAuthRateLimit({
      route: "recipe-import-from-url",
      request,
      identifier: userId,
    });
    if (!rateLimit.allowed) return rateLimitResponse(rateLimit.retryAfterSeconds);

    const payload = await parseJsonObjectBody(request, {
      maxBytes: 24 * 1024,
      allowedKeys: ["url", "rightsConfirmed", "sharedTitle", "sharedText"],
    });
    if (!readOptionalBoolean(payload, "rightsConfirmed")) {
      throw new InputValidationError("Confirme que você tem autorização para processar esse conteúdo.");
    }
    const inputUrl = readRequiredString(payload, "url", {
      fieldName: "Link do vídeo",
      minLength: 10,
      maxLength: 2048,
    });
    let source: ReturnType<typeof validateSocialVideoUrl>;
    try {
      source = validateSocialVideoUrl(inputUrl);
    } catch (error) {
      throw new InputValidationError(error instanceof Error ? error.message : "Link inválido.");
    }
    const sharedTitle = readOptionalString(payload, "sharedTitle", {
      fieldName: "Título compartilhado",
      maxLength: 300,
    });
    const sharedText = readOptionalString(payload, "sharedText", {
      fieldName: "Texto compartilhado",
      maxLength: 12_000,
    });
    const jobId = randomUUID();
    const supabase = getSupabaseServiceRoleClient();
    const { error } = await supabase.from("recipe_import_jobs").insert({
      id: jobId,
      user_id: userId,
      status: "uploaded",
      source_type: "shared_link",
      source_url: source.url,
      source_platform: source.platform,
      shared_title: sharedTitle || null,
      shared_text: sharedText || null,
      storage_path: null,
      original_filename: null,
      mime_type: null,
      file_size: null,
      rights_confirmed_at: new Date().toISOString(),
    });
    if (error) throw new Error("Não foi possível preparar a importação do link.");

    return NextResponse.json({
      id: jobId,
      status: "uploaded",
      sourceUrl: source.url,
      platform: source.platform,
    });
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Não foi possível preparar o link." },
      { status: 500 },
    );
  }
}

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { validateRecipeImportFile } from "@/features/recipes/recipe-import-validation";
import { consumeAuthRateLimit } from "@/features/security/auth-rate-limit";
import { rateLimitResponse, requireAuthUserId } from "@/features/security/auth-user";
import { serverEnv } from "@/lib/env-server";
import {
  InputValidationError,
  parseJsonObjectBody,
  readOptionalBoolean,
  readOptionalNumber,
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
      route: "recipe-import-upload-url",
      request,
      identifier: userId,
    });
    if (!rateLimit.allowed) return rateLimitResponse(rateLimit.retryAfterSeconds);

    const payload = await parseJsonObjectBody(request, {
      maxBytes: 8 * 1024,
      allowedKeys: ["fileName", "mimeType", "fileSize", "rightsConfirmed"],
    });
    const fileName = readRequiredString(payload, "fileName", {
      fieldName: "Nome do arquivo",
      minLength: 1,
      maxLength: 180,
    });
    const mimeType = readRequiredString(payload, "mimeType", {
      fieldName: "Tipo do arquivo",
      minLength: 3,
      maxLength: 100,
      lowercase: true,
    });
    const fileSize = readOptionalNumber(payload, "fileSize", {
      fieldName: "Tamanho do arquivo",
      min: 1,
      max: 25 * 1024 * 1024,
      integer: true,
    });
    if (!readOptionalBoolean(payload, "rightsConfirmed")) {
      throw new InputValidationError("Confirme que você tem autorização para processar o arquivo.");
    }
    const validated = validateRecipeImportFile({ name: fileName, type: mimeType, size: fileSize });
    const jobId = randomUUID();
    const storagePath = `${userId}/${jobId}/${validated.safeFileName}`;
    const supabase = getSupabaseServiceRoleClient();
    const { error } = await supabase.from("recipe_import_jobs").insert({
      id: jobId,
      user_id: userId,
      storage_path: storagePath,
      original_filename: fileName,
      mime_type: validated.mimeType,
      file_size: fileSize,
      rights_confirmed_at: new Date().toISOString(),
      status: "uploading",
    });
    if (error) throw new Error("Não foi possível preparar o upload.");
    const signedUpload = await supabase.storage
      .from("recipe-imports")
      .createSignedUploadUrl(storagePath, { upsert: false });
    if (signedUpload.error || !signedUpload.data?.token) {
      await supabase.from("recipe_import_jobs").delete().eq("id", jobId).eq("user_id", userId);
      throw new Error("Não foi possível assinar o upload.");
    }

    const storageUrl = new URL(serverEnv.supabaseUrl());
    if (storageUrl.hostname.endsWith(".supabase.co")) {
      storageUrl.hostname = storageUrl.hostname.replace(/\.supabase\.co$/, ".storage.supabase.co");
    }

    return NextResponse.json({
      id: jobId,
      upload: {
        protocol: "tus",
        endpoint: `${storageUrl.origin}/storage/v1/upload/resumable`,
        signature: signedUpload.data.token,
        bucketName: "recipe-imports",
        objectName: storagePath,
        contentType: validated.mimeType,
      },
    });
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Não foi possível preparar o upload." },
      { status: 500 },
    );
  }
}

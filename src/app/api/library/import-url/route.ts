import { NextResponse } from "next/server";
import { importRecipeFromUrl } from "@/features/recipes/import-from-url";
import { upsertImportedRecipeToSupabase } from "@/features/recipes/supabase-library";
import {
  InputValidationError,
  parseJsonObjectBody,
  readRequiredString,
  validationErrorResponse,
} from "@/lib/input-validation";
import { consumeAuthRateLimit } from "@/features/security/auth-rate-limit";
import { rateLimitResponse } from "@/features/security/auth-user";
import { requireAdminUserId } from "@/features/security/admin-guard";
import { assertSafeExternalHttpUrl } from "@/features/security/url-guard";
import { requireClearedRecipeSource } from "@/features/recipes/source-registry";
import { copyLicensedRecipeImage } from "@/features/recipes/ai-image";

interface ImportPayload {
  url?: string;
}

export async function POST(request: Request) {
  try {
    const endpointRateLimit = await consumeAuthRateLimit({
      route: "library-import-url",
      request,
    });
    if (!endpointRateLimit.allowed) {
      return rateLimitResponse(endpointRateLimit.retryAfterSeconds);
    }

    const admin = await requireAdminUserId(request);
    if (!admin.ok) return admin.response;

    const payload = (await parseJsonObjectBody(request, {
      maxBytes: 8 * 1024,
      allowedKeys: ["url"],
    })) as ImportPayload & Record<string, unknown>;
    const url = readRequiredString(payload, "url", {
      fieldName: "URL",
      minLength: 8,
      maxLength: 500,
    });

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new InputValidationError("URL malformada.");
    }
    await assertSafeExternalHttpUrl(parsed);
    const source = await requireClearedRecipeSource(parsed);

    const draft = await importRecipeFromUrl(parsed.toString());
    draft.sourceName = source.displayName;
    draft.sourceId = source.id;
    draft.rightsBasis = source.licenseKind;
    draft.rightsStatus = "cleared";
    draft.attribution = source.attribution;
    if (source.imagePermission && draft.imageUrl) {
      try {
        const image = await copyLicensedRecipeImage({ recipeKey: draft.slug, sourceUrl: draft.imageUrl });
        draft.imageUrl = image.imageUrl;
        draft.imageKind = image.imageKind;
        draft.imageLabel = image.imageLabel;
        draft.imageStoragePath = image.storagePath;
      } catch {
        draft.imageUrl = "/icon.png";
        draft.imageKind = "placeholder";
        draft.imageLabel = "Imagem ilustrativa";
      }
    } else {
      draft.imageUrl = "/icon.png";
      draft.imageKind = "placeholder";
      draft.imageLabel = "Imagem ilustrativa";
    }
    const recipe = await upsertImportedRecipeToSupabase(draft);

    return NextResponse.json({ recipe, source: "import-url" });
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    return NextResponse.json(
      { message: error instanceof Error ? error.message : "Falha ao importar receita por URL." },
      { status: 500 },
    );
  }
}

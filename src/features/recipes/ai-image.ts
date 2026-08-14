import "server-only";
import { randomUUID } from "node:crypto";
import { callOpenAiJson } from "@/features/recipes/openai-generator";
import type { RecipeImageKind } from "@/features/recipes/types";
import { serverEnv } from "@/lib/env-server";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";
import { assertSafeExternalHttpUrl } from "@/features/security/url-guard";

export type RecipeImageAsset = {
  imageUrl: string;
  imageKind: RecipeImageKind;
  imageLabel: string;
  storagePath?: string;
  confidence?: number;
};

async function requestImage(params: { title: string; ingredients: string[] }): Promise<Buffer> {
  const apiKey = serverEnv.openaiApiKey();
  if (!apiKey) throw new Error("OPENAI_API_KEY não configurada.");
  const response = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    signal: AbortSignal.timeout(serverEnv.openaiTimeoutMs()),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: serverEnv.openaiImageModel(),
      size: "1024x1024",
      quality: "medium",
      output_format: "webp",
      n: 1,
      prompt: `Fotografia culinária realista e apetitosa de ${params.title}. Ingredientes visíveis coerentes: ${params.ingredients
        .slice(0, 12)
        .join(
          ", ",
        )}. Composição quadrada, prato central, luz natural suave, sem pessoas, sem mãos, sem texto, sem logotipos, sem embalagens e sem marcas.`,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    data?: Array<{ b64_json?: string }>;
    error?: { message?: string };
  };
  if (!response.ok || !payload.data?.[0]?.b64_json) {
    throw new Error(payload.error?.message || "A imagem não pôde ser gerada.");
  }
  return Buffer.from(payload.data[0].b64_json, "base64");
}

async function verifyImage(params: { bytes: Buffer; title: string; ingredients: string[] }): Promise<number> {
  const result = (await callOpenAiJson({
    model: serverEnv.openaiImportModel(),
    maxOutputTokens: 120,
    prompt: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: `Compare a imagem com o prato "${params.title}" e estes ingredientes: ${params.ingredients
              .slice(0, 16)
              .join(
                ", ",
              )}. Retorne apenas {"confidence":0.0}. Penalize texto, marcas, pessoas e ingredientes incompatíveis.`,
          },
          { type: "input_image", image_url: `data:image/webp;base64,${params.bytes.toString("base64")}` },
        ],
      },
    ],
  })) as { confidence?: unknown };
  return Math.max(0, Math.min(1, Number(result.confidence) || 0));
}

export async function generateAndStoreRecipeImage(params: {
  recipeKey: string;
  title: string;
  ingredients: string[];
}): Promise<RecipeImageAsset> {
  if (!serverEnv.aiImageGenerationEnabled()) {
    return { imageUrl: "/icon.png", imageKind: "placeholder", imageLabel: "Imagem ilustrativa" };
  }

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const bytes = await requestImage(params);
      const confidence = await verifyImage({ ...params, bytes });
      if (confidence < 0.8) continue;

      const storagePath = `${params.recipeKey}/${randomUUID()}.webp`;
      const supabase = getSupabaseServiceRoleClient();
      const upload = await supabase.storage.from("recipe-images").upload(storagePath, bytes, {
        contentType: "image/webp",
        cacheControl: "31536000, immutable",
        upsert: false,
      });
      if (upload.error) throw new Error(upload.error.message);
      const publicUrl = supabase.storage.from("recipe-images").getPublicUrl(storagePath).data.publicUrl;
      return {
        imageUrl: publicUrl,
        imageKind: "ai_generated",
        imageLabel: "",
        storagePath,
        confidence,
      };
    }
  } catch (error) {
    console.warn(
      JSON.stringify({
        event: "temai.recipe_image_fallback",
        reason: error instanceof Error ? error.message.slice(0, 180) : "unknown",
      }),
    );
  }

  return { imageUrl: "/icon.png", imageKind: "placeholder", imageLabel: "Imagem ilustrativa" };
}

export async function storeOwnedRecipeImage(params: {
  recipeKey: string;
  dataUrl: string;
}): Promise<RecipeImageAsset> {
  const match = params.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=]+)$/i);
  if (!match) throw new Error("Formato de imagem inválido.");
  const mime = match[1].toLowerCase() === "jpeg" ? "image/jpeg" : `image/${match[1].toLowerCase()}`;
  const extension = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error("Imagem vazia ou maior que 5 MB.");
  const storagePath = `${params.recipeKey}/${randomUUID()}.${extension}`;
  const supabase = getSupabaseServiceRoleClient();
  const upload = await supabase.storage.from("recipe-images").upload(storagePath, bytes, {
    contentType: mime,
    cacheControl: "31536000, immutable",
    upsert: false,
  });
  if (upload.error) throw new Error("Não foi possível hospedar a imagem da receita.");
  return {
    imageUrl: supabase.storage.from("recipe-images").getPublicUrl(storagePath).data.publicUrl,
    imageKind: "owned",
    imageLabel: "Imagem da receita",
    storagePath,
  };
}

export async function copyLicensedRecipeImage(params: {
  recipeKey: string;
  sourceUrl: string;
}): Promise<RecipeImageAsset> {
  let current = new URL(params.sourceUrl);
  let response: Response | null = null;
  for (let redirect = 0; redirect < 4; redirect += 1) {
    await assertSafeExternalHttpUrl(current);
    response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "image/webp,image/png,image/jpeg" },
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    if (!location) throw new Error("Redirecionamento de imagem inválido.");
    current = new URL(location, current);
  }
  if (!response?.ok) throw new Error(`Imagem licenciada indisponível (${response?.status || "rede"}).`);
  const mime = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
  if (!["image/webp", "image/png", "image/jpeg"].includes(mime)) {
    throw new Error("A origem retornou um MIME que não é imagem.");
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error("Imagem vazia ou maior que 5 MB.");
  const extension = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
  const storagePath = `${params.recipeKey}/${randomUUID()}.${extension}`;
  const supabase = getSupabaseServiceRoleClient();
  const upload = await supabase.storage.from("recipe-images").upload(storagePath, bytes, {
    contentType: mime,
    cacheControl: "31536000, immutable",
    upsert: false,
  });
  if (upload.error) throw new Error("Não foi possível copiar a imagem licenciada.");
  return {
    imageUrl: supabase.storage.from("recipe-images").getPublicUrl(storagePath).data.publicUrl,
    imageKind: "licensed",
    imageLabel: "Imagem licenciada",
    storagePath,
  };
}

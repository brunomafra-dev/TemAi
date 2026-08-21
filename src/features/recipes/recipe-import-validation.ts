import type { LibraryCategory, RecipeImportDraft, RecipeImportSourceType } from "@/features/recipes/types";

export const RECIPE_IMPORT_MAX_BYTES = 25 * 1024 * 1024;
const RECIPE_IMPORT_EXTENSIONS = ["mp3", "mp4", "mpeg", "m4a", "wav", "webm"] as const;
const RECIPE_IMPORT_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "video/mp4",
  "video/mpeg",
  "video/webm",
]);

const categories = new Set<LibraryCategory>([
  "principais",
  "veggie",
  "massas",
  "kids",
  "sobremesas",
  "bebidas",
  "lanches",
]);
const draftFields = new Set<RecipeImportDraft["estimatedFields"][number]>([
  "title",
  "description",
  "category",
  "ingredients",
  "steps",
  "prepMinutes",
  "servings",
]);

function normalizeImportFileName(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 120) || "receita-video"
  );
}

export function validateRecipeImportFile(file: { name: string; type: string; size: number }): {
  mimeType: string;
  safeFileName: string;
} {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  if (!RECIPE_IMPORT_EXTENSIONS.includes(extension as (typeof RECIPE_IMPORT_EXTENSIONS)[number])) {
    throw new Error("Formato não permitido. Use mp3, mp4, mpeg, m4a, wav ou webm.");
  }
  if (!RECIPE_IMPORT_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new Error("O tipo real do arquivo não é aceito.");
  }
  if (!Number.isFinite(file.size) || file.size <= 0) throw new Error("Arquivo vazio.");
  if (file.size > RECIPE_IMPORT_MAX_BYTES) throw new Error("O arquivo deve ter no máximo 25 MB.");
  return { mimeType: file.type.toLowerCase(), safeFileName: normalizeImportFileName(file.name) };
}

export function hasExpectedRecipeImportSignature(bytes: Uint8Array, mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));
  if (mime === "audio/wav" || mime === "audio/x-wav") {
    return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE";
  }
  if (mime === "video/mp4" || mime === "audio/mp4" || mime === "audio/x-m4a") {
    return ascii(4, 4) === "ftyp";
  }
  if (mime === "audio/webm" || mime === "video/webm") {
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (mime === "audio/mpeg" || mime === "audio/mp3") {
    return ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  }
  if (mime === "video/mpeg") {
    return bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && [0xb3, 0xba].includes(bytes[3]);
  }
  return false;
}

function strings(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, limit);
}

export function normalizeRecipeImportDraft(
  value: unknown,
  sourceType: RecipeImportSourceType = "uploaded_video",
): RecipeImportDraft {
  const input = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const category = categories.has(input.category as LibraryCategory)
    ? (input.category as LibraryCategory)
    : "principais";
  const ingredients = strings(input.ingredients, 120);
  const steps = strings(input.steps, 120);
  if (!ingredients.length || !steps.length) {
    throw new Error("O conteúdo do vídeo não produziu ingredientes e etapas suficientes.");
  }

  const estimatedFields = strings(input.estimatedFields, 7).filter(
    (field): field is RecipeImportDraft["estimatedFields"][number] =>
      draftFields.has(field as RecipeImportDraft["estimatedFields"][number]),
  );
  const prepMinutes = Math.max(1, Math.min(1440, Math.round(Number(input.prepMinutes) || 30)));
  const servings = Math.max(1, Math.min(100, Math.round(Number(input.servings) || 2)));
  const confidence = Math.max(0, Math.min(1, Number(input.confidence) || 0));

  return {
    title:
      typeof input.title === "string" && input.title.trim()
        ? input.title.trim().slice(0, 160)
        : "Receita importada",
    description:
      typeof input.description === "string" && input.description.trim()
        ? input.description.trim().slice(0, 1000)
        : sourceType === "shared_link"
          ? "Receita estruturada a partir de um vídeo compartilhado."
          : "Receita estruturada a partir de um arquivo enviado.",
    category,
    ingredients,
    steps,
    prepMinutes,
    servings,
    estimatedFields,
    confidence,
    sourceType,
    state: "review",
  };
}

import { describe, expect, it } from "vitest";
import {
  RECIPE_IMPORT_MAX_BYTES,
  hasExpectedRecipeImportSignature,
  normalizeRecipeImportDraft,
  validateRecipeImportFile,
} from "@/features/recipes/recipe-import-validation";

describe("validateRecipeImportFile", () => {
  it("accepts supported video", () => {
    expect(validateRecipeImportFile({ name: "receita.mp4", type: "video/mp4", size: 1024 })).toEqual({
      mimeType: "video/mp4",
      safeFileName: "receita.mp4",
    });
  });

  it("rejects forbidden format, incorrect mime and files above 25 MB", () => {
    expect(() => validateRecipeImportFile({ name: "receita.mov", type: "video/quicktime", size: 1 })).toThrow(
      "Formato",
    );
    expect(() => validateRecipeImportFile({ name: "receita.mp4", type: "text/plain", size: 1 })).toThrow(
      "tipo real",
    );
    expect(() =>
      validateRecipeImportFile({
        name: "receita.webm",
        type: "video/webm",
        size: RECIPE_IMPORT_MAX_BYTES + 1,
      }),
    ).toThrow("25 MB");
  });
});

describe("hasExpectedRecipeImportSignature", () => {
  it("recognizes WAV and rejects a spoofed MIME", () => {
    const wav = new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WAVE")]);
    expect(hasExpectedRecipeImportSignature(wav, "audio/wav")).toBe(true);
    expect(hasExpectedRecipeImportSignature(new Uint8Array(Buffer.from("plain text")), "audio/wav")).toBe(
      false,
    );
  });
});

describe("normalizeRecipeImportDraft", () => {
  it("keeps inferred fields explicit and clamps confidence", () => {
    const draft = normalizeRecipeImportDraft({
      title: "Bolo de chocolate",
      description: "Macio",
      category: "sobremesas",
      ingredients: ["2 ovos", "chocolate"],
      steps: ["Misture", "Asse"],
      prepMinutes: 40,
      servings: 8,
      estimatedFields: ["prepMinutes", "invalid"],
      confidence: 2,
    });
    expect(draft.estimatedFields).toEqual(["prepMinutes"]);
    expect(draft.confidence).toBe(1);
    expect(draft.state).toBe("review");
  });

  it("rejects an incomplete transcription", () => {
    expect(() => normalizeRecipeImportDraft({ ingredients: [], steps: [] })).toThrow("ingredientes e etapas");
  });

  it("preserves shared links as the draft source", () => {
    const draft = normalizeRecipeImportDraft(
      { ingredients: ["2 ovos"], steps: ["Cozinhe"] },
      "shared_link",
    );
    expect(draft.sourceType).toBe("shared_link");
    expect(draft.description).toContain("vídeo compartilhado");
  });
});

import { describe, expect, it } from "vitest";
import { getUserFacingMessage } from "@/lib/user-facing-error";

describe("getUserFacingMessage", () => {
  it("hides infrastructure details", () => {
    expect(
      getUserFacingMessage(new Error("SUPADATA_API_KEY não configurada no servidor."), "Tente novamente."),
    ).toBe("Tente novamente.");
    expect(getUserFacingMessage(new Error("Falha ao consultar Supabase: timeout"), "Tente novamente.")).toBe(
      "Tente novamente.",
    );
  });

  it("turns authentication failures into an actionable message", () => {
    expect(getUserFacingMessage(new Error("Sessão obrigatória."), "Tente novamente.")).toBe(
      "Entre na sua conta para continuar.",
    );
  });

  it("preserves safe and concise guidance", () => {
    const message = "Confira se o vídeo está público e tente novamente.";
    expect(getUserFacingMessage(new Error(message), "Tente novamente.")).toBe(message);
  });
});

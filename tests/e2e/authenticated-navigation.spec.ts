import { expect, test } from "@playwright/test";

const email = process.env.E2E_USER_EMAIL;
const password = process.env.E2E_USER_PASSWORD;

test.describe("authenticated product journey", () => {
  test.skip(!email || !password, "Set E2E_USER_EMAIL and E2E_USER_PASSWORD to run authenticated journeys.");

  test("signs in and reaches the main product areas", async ({ page }) => {
    await page.goto("/auth");
    await page.getByPlaceholder("Email").fill(email!);
    await page.getByPlaceholder("Senha").fill(password!);
    await page.getByRole("button", { name: "Entrar", exact: true }).last().click();

    await expect(page).toHaveURL("/");
    await expect(page.getByText(/^Olá,/)).toBeVisible();

    await page.goto("/biblioteca");
    await expect(page.getByRole("heading", { name: "Biblioteca de receitas" })).toBeVisible();

    await page.goto("/criar");
    await expect(page.getByRole("heading", { name: "Criar receita" })).toBeVisible();
    await expect(page.getByText("Como você quer começar?")).toBeVisible();

    await page.goto("/importar-video");
    await expect(page.getByRole("heading", { name: "Importar receita de vídeo" })).toBeVisible();

    await page.goto("/despensa");
    await expect(page.getByRole("heading", { name: "Despensa Inteligente" })).toBeVisible();
  });
});

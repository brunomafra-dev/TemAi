import { expect, test } from "@playwright/test";

test("legal pages stay publicly available", async ({ page }) => {
  await page.goto("/privacidade");
  await expect(page.getByRole("heading", { name: "Política de Privacidade" })).toBeVisible();
  await page.goto("/termos");
  await expect(page.getByRole("heading", { name: "Termos de Uso" })).toBeVisible();
});

test("local recipe placeholder is available offline-safe", async ({ request }) => {
  const response = await request.get("/icon.png");
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-type"]).toContain("image/png");
});

test("installed Android PWA registers TemAi as a share target", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBeTruthy();
  const manifest = (await response.json()) as {
    share_target?: { action?: string; method?: string; params?: Record<string, string> };
  };
  expect(manifest.share_target).toEqual({
    action: "/importar-video",
    method: "GET",
    params: { title: "title", text: "text", url: "url" },
  });
});

test("catalog filters expose only the reviewed wave", async ({ request }) => {
  const expectedCategories = {
    principais: 49,
    sobremesas: 31,
    lanches: 25,
    veggie: 25,
    massas: 18,
    bebidas: 14,
    kids: 13,
  } as const;

  for (const [category, expectedTotal] of Object.entries(expectedCategories)) {
    const response = await request.get(
      `/api/library/search?category=${category}&page=1&pageSize=24&seed=e2e-current&catalog=curated-live-20260823`,
    );
    expect(response.ok()).toBeTruthy();
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["x-temai-catalog-version"]).toBe("curated-live-20260823");

    const body = (await response.json()) as {
      recipes: Array<{
        category?: string;
        sourceLabel?: string;
        imageUrl?: string;
      }>;
      pagination: { total: number };
    };

    expect(body.pagination.total).toBe(expectedTotal);
    expect(body.recipes.length).toBeGreaterThan(0);
    for (const recipe of body.recipes) {
      expect(recipe.category).toBe(category);
      expect(recipe.sourceLabel).toBe("TemAi Cozinha");
      expect(recipe.imageUrl).toContain("/storage/v1/object/public/recipe-images/originals/wave-");
    }
  }
});

test("marketing page presents the product as a transparent beta", async ({ page }) => {
  await page.goto("/site");
  await expect(page.getByText(/beta fechado/i).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /uma base séria para o beta/i })).toBeVisible();
  await expect(page.getByText("Marina Costa")).toHaveCount(0);
  await expect(page.getByText("Apple Store", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Instalar pelo Safari", { exact: true })).toBeVisible();
});

test("video import and pantry APIs are enabled and protected by authentication", async ({ request }) => {
  const pantryResponse = await request.get("/api/pantry");
  expect(pantryResponse.status()).toBe(401);

  const importResponse = await request.post("/api/recipe-imports/upload-url", {
    data: {},
  });
  expect(importResponse.status()).toBe(401);

  const linkImportResponse = await request.post("/api/recipe-imports/from-url", {
    data: { url: "https://youtu.be/example", rightsConfirmed: true },
  });
  expect(linkImportResponse.status()).toBe(401);
});

test("service worker serves the offline fallback", async ({ context, page }) => {
  await page.goto("/");
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false;
    await navigator.serviceWorker.ready;
    return Boolean(navigator.serviceWorker.controller);
  });

  await context.setOffline(true);
  try {
    await page.goto(`/offline-check-${Date.now()}`);
    await expect(page.getByRole("heading", { name: /offline/i })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

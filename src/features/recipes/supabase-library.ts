import type { LibraryCategory, Recipe } from "@/features/recipes/types";
import type { ImportedRecipeDraft } from "@/features/recipes/import-from-url";
import { getRecipeDifficulty } from "@/features/recipes/quality";
import { serverEnv } from "@/lib/env-server";

interface SupabaseRecipeRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  ingredients: string[];
  steps: string[];
  prep_minutes: number;
  servings: number;
  image_url: string | null;
  source_name: string;
  source_url?: string | null;
  attribution?: string | null;
  image_kind?: "owned" | "licensed" | "ai_generated" | "placeholder" | null;
  image_label?: string | null;
  created_at?: string;
  author_user_id?: string | null;
  moderation_status?: string;
  moderation_result?: Record<string, unknown> | null;
}

type SupabasePopularRecipeRow = SupabaseRecipeRow & {
  rating_average: number | string | null;
  rating_count: number | string | null;
  view_count: number | string | null;
};

type SupabaseSearchRecipeRow = SupabaseRecipeRow & {
  total_count: number | string | null;
};

const allowedCategories = new Set<LibraryCategory>([
  "principais",
  "veggie",
  "massas",
  "kids",
  "sobremesas",
  "bebidas",
  "lanches",
]);

export interface PagedRecipeResult {
  recipes: Recipe[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function decodeHtmlEntities(value: string): string {
  let decoded = value;
  const named: Record<string, string> = {
    "&aacute;": "\u00E1",
    "&agrave;": "\u00E0",
    "&acirc;": "\u00E2",
    "&atilde;": "\u00E3",
    "&eacute;": "\u00E9",
    "&ecirc;": "\u00EA",
    "&iacute;": "\u00ED",
    "&oacute;": "\u00F3",
    "&ocirc;": "\u00F4",
    "&otilde;": "\u00F5",
    "&uacute;": "\u00FA",
    "&uuml;": "\u00FC",
    "&ccedil;": "\u00E7",
    "&Aacute;": "\u00C1",
    "&Agrave;": "\u00C0",
    "&Acirc;": "\u00C2",
    "&Atilde;": "\u00C3",
    "&Eacute;": "\u00C9",
    "&Ecirc;": "\u00CA",
    "&Iacute;": "\u00CD",
    "&Oacute;": "\u00D3",
    "&Ocirc;": "\u00D4",
    "&Otilde;": "\u00D5",
    "&Uacute;": "\u00DA",
    "&Uuml;": "\u00DC",
    "&Ccedil;": "\u00C7",
  };

  for (let i = 0; i < 3; i += 1) {
    const next = decoded
      .replace(/&amp;/gi, "&")
      .replace(/&nbsp;/gi, " ")
      .replace(/&deg;/gi, "\u00B0")
      .replace(/&ordm;/gi, "\u00BA")
      .replace(/&ordf;/gi, "\u00AA")
      .replace(/&frac12;/gi, "1/2")
      .replace(/&frac14;/gi, "1/4")
      .replace(/&frac34;/gi, "3/4")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
      .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
      .replace(/&([a-z]+);/gi, (entity) => named[entity] || entity)
      .replace(/\s+/g, " ")
      .trim();
    if (next === decoded) break;
    decoded = next;
  }

  return decoded;
}

function getSupabaseEnv() {
  try {
    let key = "";
    try {
      key = serverEnv.supabaseServiceRoleKey();
    } catch {
      key = serverEnv.supabaseAnonKey();
    }

    return {
      url: serverEnv.supabaseUrl(),
      key,
    };
  } catch {
    return { url: "", key: "" };
  }
}

function canUseSupabase(): boolean {
  const { url, key } = getSupabaseEnv();
  return Boolean(url && key);
}

function catalogRightsQuery(): string {
  if (!serverEnv.legacyCatalogEnabled()) return "&rights_status=eq.cleared";
  const now = encodeURIComponent(new Date().toISOString());
  return `&rights_status=in.(cleared,legacy_transition)&or=(rights_status.eq.cleared,legacy_expires_at.gt.${now})`;
}

function mapRowToRecipe(row: SupabaseRecipeRow): Recipe {
  const category = allowedCategories.has(row.category as LibraryCategory)
    ? (row.category as LibraryCategory)
    : undefined;

  const recipe: Recipe = {
    id: row.slug,
    title: decodeHtmlEntities(row.title || ""),
    description: decodeHtmlEntities(row.description || ""),
    category,
    ingredients: (row.ingredients || []).map((item) => decodeHtmlEntities(item)),
    steps: (row.steps || []).map((item) => decodeHtmlEntities(item)),
    prepMinutes: row.prep_minutes || 30,
    servings: row.servings || 2,
    imageUrl: row.image_url || undefined,
    sourceLabel: row.source_name || "TemAi Curadoria",
    sourceUrl: row.source_url || undefined,
    attribution: row.attribution || undefined,
    imageKind: row.image_kind || undefined,
    imageLabel: row.image_label || undefined,
    origin: "library",
  };

  return {
    ...recipe,
    difficulty: getRecipeDifficulty(recipe),
  };
}

function hasAnimalProtein(text: string): boolean {
  return /(?:^|[^a-z0-9])(carne bovina|carne suina|frango|peixe|camarao|atum|salmao|bacalhau|linguica|presunto|bacon|chicken|beef|pork|fish|shrimp|tuna|salmon|ham|sausage|meat|seafood)(?=$|[^a-z0-9])/i.test(
    normalizeSearchText(text),
  );
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeSearchText(value: string): string[] {
  const normalized = normalizeSearchText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return [];
  return Array.from(new Set(normalized.split(" ").filter((token) => token.length >= 2)));
}

function tokenMatches(queryToken: string, fieldTokens: string[]): boolean {
  return fieldTokens.some(
    (fieldToken) =>
      fieldToken === queryToken || (queryToken.length >= 4 && fieldToken.startsWith(queryToken)),
  );
}

function scoreRecipeSearch(recipe: Recipe, queryTokens: string[]): number {
  if (!queryTokens.length) return 0;

  const titleTokens = tokenizeSearchText(recipe.title);
  const ingredientTokens = tokenizeSearchText(recipe.ingredients.join(" "));
  const categoryTokens = tokenizeSearchText(recipe.category || "");
  const allTokens = [...titleTokens, ...ingredientTokens, ...categoryTokens];

  if (!queryTokens.every((token) => tokenMatches(token, allTokens))) {
    return 0;
  }

  return queryTokens.reduce((score, token) => {
    if (tokenMatches(token, titleTokens)) return score + 100;
    if (tokenMatches(token, ingredientTokens)) return score + 70;
    if (tokenMatches(token, categoryTokens)) return score + 35;
    return score;
  }, 0);
}

type SupabaseFetchOptions = RequestInit & {
  withCount?: boolean;
  next?: { revalidate?: number | false };
};

async function supabaseFetch(pathAndQuery: string, options: boolean | SupabaseFetchOptions = false) {
  const { url, key } = getSupabaseEnv();
  if (!url || !key) {
    throw new Error("Supabase não configurado.");
  }

  const withCount = typeof options === "boolean" ? options : Boolean(options.withCount);
  const init = typeof options === "boolean" ? {} : options;
  const shouldUseDefaultCache = !("cache" in init) && !("next" in init);
  const response = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(withCount ? { Prefer: "count=exact" } : {}),
      ...(init.headers || {}),
    },
    ...(shouldUseDefaultCache ? { next: { revalidate: 60 * 5 } } : {}),
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Falha ao consultar Supabase: ${message}`);
  }

  return response;
}

function sanitizePage(value?: number): number {
  if (!value || !Number.isFinite(value)) return 1;
  return Math.max(1, Math.floor(value));
}

function sanitizePageSize(value?: number): number {
  if (!value || !Number.isFinite(value)) return 12;
  return Math.max(6, Math.min(24, Math.floor(value)));
}

export async function searchRecipesFromSupabase(params: {
  query?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  seed?: string;
}): Promise<PagedRecipeResult> {
  if (serverEnv.librarySearchEngine() !== "legacy") {
    try {
      return await searchRecipesWithRpcFromSupabase(params);
    } catch (error) {
      console.warn(
        JSON.stringify({
          event: "temai.library_search_fallback",
          reason: error instanceof Error ? error.message.slice(0, 160) : "unknown",
        }),
      );
    }
  }

  return searchRecipesLegacyFromSupabase(params);
}

async function searchRecipesWithRpcFromSupabase(params: {
  query?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  seed?: string;
}): Promise<PagedRecipeResult> {
  const page = sanitizePage(params.page);
  const pageSize = sanitizePageSize(params.pageSize);

  if (!canUseSupabase()) {
    return { recipes: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const runRpc = async (targetPage: number) => {
    const response = await supabaseFetch("rpc/search_recipes_br_v2", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_query: params.query?.trim() || "",
        p_category: params.category?.trim() || "",
        p_page: targetPage,
        p_page_size: pageSize,
        p_seed: params.seed?.trim() || "default-seed",
        p_include_legacy: serverEnv.legacyCatalogEnabled(),
      }),
    });
    return (await response.json()) as SupabaseSearchRecipeRow[];
  };

  let rows = await runRpc(page);
  let total = Number(rows[0]?.total_count || 0);
  let totalPages = Math.max(1, Math.ceil(total / pageSize));
  let safePage = Math.min(page, totalPages);

  if (!rows.length && page > 1) {
    const firstPageRows = await runRpc(1);
    total = Number(firstPageRows[0]?.total_count || 0);
    totalPages = Math.max(1, Math.ceil(total / pageSize));
    safePage = Math.min(page, totalPages);
    rows = total > 0 ? await runRpc(safePage) : [];
  }

  return {
    recipes: rows.map(mapRowToRecipe),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

async function searchRecipesLegacyFromSupabase(params: {
  query?: string;
  category?: string;
  page?: number;
  pageSize?: number;
  seed?: string;
}): Promise<PagedRecipeResult> {
  const page = sanitizePage(params.page);
  const pageSize = sanitizePageSize(params.pageSize);

  if (!canUseSupabase()) {
    return { recipes: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const search = params.query?.trim();
  const category = params.category?.trim();
  const seed = params.seed?.trim() || "default-seed";
  let query =
    "recipes_br?select=id,slug,title,description,category,ingredients,steps,prep_minutes,servings,image_url,source_name,source_url,attribution,image_kind,image_label&is_published=eq.true&moderation_status=eq.approved";

  query += catalogRightsQuery();

  if (category && category !== "todas") {
    query += `&category=eq.${encodeURIComponent(category)}`;
  }
  query += "&limit=5000";

  const response = await supabaseFetch(query, { cache: "no-store" });
  const rows = (await response.json()) as SupabaseRecipeRow[];
  const mapped = rows.map(mapRowToRecipe);
  const searchTokens = search ? tokenizeSearchText(search) : [];
  const searched = searchTokens.length
    ? mapped
        .map((recipe) => ({
          recipe,
          searchScore: scoreRecipeSearch(recipe, searchTokens),
        }))
        .filter((entry) => entry.searchScore > 0)
    : mapped.map((recipe) => ({ recipe, searchScore: 0 }));
  const safe =
    category === "veggie"
      ? searched.filter(
          (entry) =>
            !hasAnimalProtein(
              `${entry.recipe.title} ${entry.recipe.description} ${entry.recipe.ingredients.join(" ")}`,
            ),
        )
      : searched;

  const ranked = safe
    .map((entry) => ({
      recipe: entry.recipe,
      searchScore: entry.searchScore,
      rank: hashString(`${seed}:${entry.recipe.id}`),
    }))
    .sort(
      (a, b) => b.searchScore - a.searchScore || a.rank - b.rank || a.recipe.id.localeCompare(b.recipe.id),
    )
    .map((entry) => entry.recipe);

  const total = ranked.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const safeOffset = (safePage - 1) * pageSize;
  const paged = ranked.slice(safeOffset, safeOffset + pageSize);

  return {
    recipes: paged,
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return hash >>> 0;
}

async function getReplacementRecipeFromSupabase(legacySlug: string): Promise<Recipe | null> {
  const legacyResponse = await supabaseFetch(
    `recipes_br?select=id&slug=eq.${encodeURIComponent(legacySlug)}&limit=1`,
    { cache: "no-store" },
  );
  const legacyRows = (await legacyResponse.json()) as Array<{ id: string }>;
  if (!legacyRows[0]?.id) return null;

  const replacementResponse = await supabaseFetch(
    `recipe_replacements?select=replacement_recipe_id&legacy_recipe_id=eq.${encodeURIComponent(legacyRows[0].id)}&limit=1`,
    { cache: "no-store" },
  );
  const replacements = (await replacementResponse.json()) as Array<{ replacement_recipe_id: string }>;
  if (!replacements[0]?.replacement_recipe_id) return null;

  const recipeResponse = await supabaseFetch(
    `recipes_br?select=id,slug,title,description,category,ingredients,steps,prep_minutes,servings,image_url,source_name,source_url,attribution,image_kind,image_label&id=eq.${encodeURIComponent(replacements[0].replacement_recipe_id)}&is_published=eq.true&moderation_status=eq.approved${catalogRightsQuery()}&limit=1`,
    { cache: "no-store" },
  );
  const recipeRows = (await recipeResponse.json()) as SupabaseRecipeRow[];
  return recipeRows[0] ? mapRowToRecipe(recipeRows[0]) : null;
}

export async function getRecipeBySlugFromSupabase(slug: string): Promise<Recipe | null> {
  if (!canUseSupabase()) {
    return null;
  }

  const response = await supabaseFetch(
    `recipes_br?select=id,slug,title,description,category,ingredients,steps,prep_minutes,servings,image_url,source_name,source_url,attribution,image_kind,image_label&slug=eq.${encodeURIComponent(slug)}&is_published=eq.true&moderation_status=eq.approved${catalogRightsQuery()}&limit=1`,
    { cache: "no-store" },
  );
  const rows = (await response.json()) as SupabaseRecipeRow[];
  if (!rows.length) return getReplacementRecipeFromSupabase(slug);
  return mapRowToRecipe(rows[0]);
}

export async function getPopularRecipesFromSupabase(limit = 8): Promise<
  Array<{
    recipe: Recipe;
    ratingAverage: number;
    ratingCount: number;
    viewCount: number;
    rating: number;
  }>
> {
  if (!canUseSupabase()) {
    return [];
  }

  const safeLimit = Math.max(4, Math.min(20, Math.floor(limit)));
  const response = await supabaseFetch("rpc/get_popular_recipes_br_v2", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_limit: safeLimit,
      p_include_legacy: serverEnv.legacyCatalogEnabled(),
    }),
  });
  const rows = (await response.json()) as SupabasePopularRecipeRow[];

  return rows.map((row) => {
    const ratingAverage = Number(row.rating_average || 0);
    return {
      recipe: mapRowToRecipe(row),
      ratingAverage,
      ratingCount: Number(row.rating_count || 0),
      viewCount: Number(row.view_count || 0),
      rating: ratingAverage > 0 ? Number((ratingAverage / 2).toFixed(1)) : 0,
    };
  });
}

export async function upsertImportedRecipeToSupabase(recipe: ImportedRecipeDraft): Promise<Recipe> {
  const { url, key } = getSupabaseEnv();
  if (!url || !key) {
    throw new Error("Supabase não configurado.");
  }

  const payload = {
    slug: recipe.slug,
    title: recipe.title,
    description: recipe.description,
    category: recipe.category,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    prep_minutes: recipe.prepMinutes,
    servings: recipe.servings,
    image_url: recipe.imageUrl || "/icon.png",
    source_name: recipe.sourceName,
    source_url: recipe.sourceUrl,
    source_id: recipe.sourceId || null,
    rights_basis: recipe.rightsBasis || (recipe.authorUserId ? "user_grant" : "unknown"),
    rights_status: recipe.rightsStatus || (recipe.authorUserId ? "cleared" : "review"),
    attribution: recipe.attribution || recipe.sourceName,
    rights_verified_at: recipe.rightsStatus === "cleared" ? new Date().toISOString() : null,
    image_kind: recipe.imageKind || (recipe.imageUrl ? "owned" : "placeholder"),
    image_label: recipe.imageLabel || (recipe.imageUrl ? "Imagem da receita" : "Imagem ilustrativa"),
    image_storage_path: recipe.imageStoragePath || null,
    image_mime: recipe.imageMime || null,
    image_bytes: recipe.imageBytes || null,
    image_checked_at: new Date().toISOString(),
    is_published: recipe.isPublished ?? true,
    author_user_id: recipe.authorUserId || null,
    moderation_status: recipe.moderationStatus || "approved",
    moderation_reason: recipe.moderationReason || null,
    moderation_result: recipe.moderationResult || {},
    moderated_at: recipe.moderatedAt || new Date().toISOString(),
  };

  const response = await fetch(`${url}/rest/v1/recipes_br?on_conflict=slug`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Falha ao salvar receita importada no Supabase: ${errorText}`);
  }

  const rows = (await response.json()) as SupabaseRecipeRow[];
  if (!rows.length) {
    throw new Error("Nenhuma receita retornada apos salvar.");
  }

  return mapRowToRecipe(rows[0]);
}

export async function refreshAuthorBadgesInSupabase(authorHandle: string): Promise<void> {
  const { url, key } = getSupabaseEnv();
  if (!url || !key) {
    throw new Error("Supabase não configurado.");
  }

  const response = await fetch(`${url}/rest/v1/rpc/refresh_author_badges`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_author_handle: authorHandle }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Falha ao atualizar badges do autor: ${errorText}`);
  }
}

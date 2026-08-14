import fs from "node:fs";
import path from "node:path";

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    process.env[key] ||= value;
  }
}

loadEnv(path.join(process.cwd(), ".env.local"));
loadEnv(path.join(process.cwd(), ".env"));

const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) throw new Error("Configure Supabase para auditar receitas.");

async function fetchRecipes() {
  const all = [];
  for (let offset = 0; ; offset += 1000) {
    const response = await fetch(
      `${url}/rest/v1/recipes_br?select=id,slug,title,description,category,ingredients,steps,prep_minutes,servings,image_url,rights_status,moderation_status,is_published,parent_recipe_id,legacy_expires_at&is_published=eq.true&limit=1000&offset=${offset}`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    );
    if (!response.ok) throw new Error(`Falha no Supabase: ${await response.text()}`);
    const page = await response.json();
    all.push(...page);
    if (page.length < 1000) return all;
  }
}

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function ingredientTokens(recipe) {
  return new Set((recipe.ingredients || []).flatMap((item) => normalize(item).match(/[a-z]{3,}/g) || []));
}

function jaccard(left, right) {
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const value of left) if (right.has(value)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

const recipes = await fetchRecipes();
const safe = recipes.filter(
  (recipe) => recipe.rights_status === "cleared" && recipe.moderation_status === "approved",
);
const legacy = recipes.filter((recipe) => recipe.rights_status === "legacy_transition");
const failures = [];
const allowedCategories = new Set([
  "principais",
  "sobremesas",
  "lanches",
  "veggie",
  "massas",
  "bebidas",
  "kids",
]);

for (const recipe of safe) {
  if (!recipe.title?.trim()) failures.push(`${recipe.slug}: título ausente`);
  if (!recipe.description?.trim()) failures.push(`${recipe.slug}: descrição ausente`);
  if (!recipe.ingredients?.length) failures.push(`${recipe.slug}: ingredientes ausentes`);
  if (!recipe.steps?.length) failures.push(`${recipe.slug}: etapas ausentes`);
  if (!(recipe.prep_minutes > 0)) failures.push(`${recipe.slug}: tempo inválido`);
  if (!(recipe.servings > 0)) failures.push(`${recipe.slug}: porções inválidas`);
  if (!recipe.image_url?.trim()) failures.push(`${recipe.slug}: imagem ausente`);
  if (!allowedCategories.has(recipe.category)) {
    failures.push(`${recipe.slug}: categoria ausente ou inválida (${recipe.category || "vazia"})`);
  }
  if (/^https?:\/\//i.test(recipe.image_url || "")) {
    const imageHost = new URL(recipe.image_url).hostname;
    const storageHost = new URL(url).hostname;
    if (imageHost !== storageHost) failures.push(`${recipe.slug}: hotlink externo (${imageHost})`);
  }
}

const titles = new Map();
for (const recipe of safe.filter((item) => !item.parent_recipe_id)) {
  const keyTitle = normalize(recipe.title);
  const existing = titles.get(keyTitle);
  if (existing) failures.push(`${recipe.slug}: título duplicado de ${existing}`);
  else titles.set(keyTitle, recipe.slug);
}

const tokenized = safe.map((recipe) => ({ recipe, tokens: ingredientTokens(recipe) }));
for (let left = 0; left < tokenized.length; left += 1) {
  for (let right = left + 1; right < tokenized.length; right += 1) {
    const a = tokenized[left].recipe;
    const b = tokenized[right].recipe;
    if (a.parent_recipe_id || b.parent_recipe_id) continue;
    const similarity = jaccard(tokenized[left].tokens, tokenized[right].tokens);
    if (similarity >= 0.85)
      failures.push(`${a.slug} ~ ${b.slug}: ingredientes ${(similarity * 100).toFixed(0)}% similares`);
  }
}

const categories = safe.reduce((result, recipe) => {
  result[recipe.category] = (result[recipe.category] || 0) + 1;
  return result;
}, {});
const legacyCutoffs = legacy
  .map((recipe) => recipe.legacy_expires_at)
  .filter(Boolean)
  .sort();

console.log(
  JSON.stringify(
    {
      published: recipes.length,
      cleared: safe.length,
      legacyTransition: legacy.length,
      legacyCutoffFirst: legacyCutoffs[0] || null,
      legacyCutoffLast: legacyCutoffs.at(-1) || null,
      categories,
      failures,
    },
    null,
    2,
  ),
);
if (failures.length) process.exitCode = 1;

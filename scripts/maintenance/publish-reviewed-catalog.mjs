import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=]+)=(.*)$/);
    if (!match) continue;
    process.env[match[1].trim()] ||= match[2].trim().replace(/^['"]|['"]$/g, "");
  }
}

loadEnv(path.join(process.cwd(), ".env.local"));
loadEnv(path.join(process.cwd(), ".env"));

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const inputArg = process.argv.find((value) => value.startsWith("--input="));
const inputPath = path.resolve(
  inputArg?.slice("--input=".length) || path.join("content", "catalog", "wave-25.json"),
);
const imageDirectory = path.join(path.dirname(inputPath), "images", path.basename(inputPath, ".json"));
const allowedCategories = new Set([
  "principais",
  "sobremesas",
  "lanches",
  "veggie",
  "massas",
  "bebidas",
  "kids",
]);
const expectedDistribution = {
  25: { principais: 8, sobremesas: 5, lanches: 3, veggie: 3, massas: 2, bebidas: 2, kids: 2 },
  100: { principais: 28, sobremesas: 18, lanches: 14, veggie: 14, massas: 10, bebidas: 8, kids: 8 },
  125: { principais: 36, sobremesas: 23, lanches: 17, veggie: 17, massas: 12, bebidas: 10, kids: 10 },
  150: { principais: 42, sobremesas: 27, lanches: 21, veggie: 21, massas: 15, bebidas: 12, kids: 12 },
  175: { principais: 49, sobremesas: 31, lanches: 25, veggie: 25, massas: 18, bebidas: 14, kids: 13 },
};

function loadCatalog(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const ownRecipes = (Array.isArray(raw.recipes) ? raw.recipes : []).map((recipe) => ({
    ...recipe,
    imageWave: Number(raw.wave),
  }));
  if (!raw.baseCatalog) return { ...raw, recipes: ownRecipes };

  const basePath = path.resolve(path.dirname(filePath), raw.baseCatalog);
  if (!fs.existsSync(basePath)) throw new Error(`Catálogo-base não encontrado: ${basePath}`);
  const base = loadCatalog(basePath);
  return { ...raw, recipes: [...base.recipes, ...ownRecipes] };
}

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function ingredientTokens(ingredients) {
  return new Set(
    ingredients
      .join(" ")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 3),
  );
}

function jaccard(left, right) {
  const intersection = [...left].filter((token) => right.has(token)).length;
  const union = new Set([...left, ...right]).size;
  return union ? intersection / union : 0;
}

async function validateCatalog(catalog) {
  const issues = [];
  const wave = Number(catalog.wave);
  const recipes = Array.isArray(catalog.recipes) ? catalog.recipes : [];
  const titles = new Map();
  const slugs = new Set();
  const tokenSets = [];
  const distribution = Object.fromEntries([...allowedCategories].map((category) => [category, 0]));

  if (catalog.rightsBasis !== "temai_original") issues.push("rightsBasis deve ser temai_original");
  if (catalog.reviewStatus !== "approved") issues.push("reviewStatus deve ser approved");
  if (!expectedDistribution[wave]) issues.push(`onda não suportada pelo publicador local: ${wave}`);
  if (recipes.length !== wave) issues.push(`a onda ${wave} exige exatamente ${wave} receitas`);

  for (const recipe of recipes) {
    const label = recipe.slug || recipe.title || "receita sem identificação";
    const titleKey = normalize(recipe.title);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(recipe.slug || ""))) {
      issues.push(`${label}: slug inválido`);
    }
    if (slugs.has(recipe.slug)) issues.push(`${label}: slug duplicado`);
    slugs.add(recipe.slug);
    if (!titleKey || titles.has(titleKey)) issues.push(`${label}: título ausente ou duplicado`);
    titles.set(titleKey, label);
    if (String(recipe.description || "").trim().length < 10) issues.push(`${label}: descrição curta`);
    if (!allowedCategories.has(recipe.category)) issues.push(`${label}: categoria inválida`);
    else distribution[recipe.category] += 1;
    if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length < 3) {
      issues.push(`${label}: ingredientes incompletos`);
    }
    if (!Array.isArray(recipe.steps) || recipe.steps.length < 2) issues.push(`${label}: etapas incompletas`);
    if (!Number.isInteger(recipe.prepMinutes) || recipe.prepMinutes < 1) {
      issues.push(`${label}: tempo inválido`);
    }
    if (!Number.isInteger(recipe.servings) || recipe.servings < 1) {
      issues.push(`${label}: porções inválidas`);
    }
    if (!String(recipe.imageFile || "").endsWith(".webp")) issues.push(`${label}: imagem deve ser WebP`);

    const imagePath = path.join(
      path.dirname(imageDirectory),
      `wave-${recipe.imageWave || wave}`,
      String(recipe.imageFile || ""),
    );
    if (!fs.existsSync(imagePath)) {
      issues.push(`${label}: imagem ausente (${recipe.imageFile})`);
    } else {
      const metadata = await sharp(imagePath).metadata();
      const bytes = fs.statSync(imagePath).size;
      if (metadata.format !== "webp" || metadata.width !== 1024 || metadata.height !== 1024) {
        issues.push(`${label}: imagem deve ser WebP 1024x1024`);
      }
      if (bytes < 1 || bytes > 5 * 1024 * 1024) issues.push(`${label}: imagem excede o limite de 5 MB`);
    }

    if (Array.isArray(recipe.ingredients)) {
      const tokens = ingredientTokens(recipe.ingredients);
      for (const previous of tokenSets) {
        const similarity = jaccard(tokens, previous.tokens);
        if (similarity >= 0.85) {
          issues.push(
            `${label}: ingredientes muito semelhantes a ${previous.label} (${similarity.toFixed(2)})`,
          );
        }
      }
      tokenSets.push({ label, tokens });
    }
  }

  const expected = expectedDistribution[wave];
  if (expected) {
    for (const [category, count] of Object.entries(expected)) {
      if (distribution[category] !== count) {
        issues.push(`${category}: distribuição ${distribution[category]}/${count}`);
      }
    }
  }

  if (issues.length) throw new Error(`Catálogo reprovado:\n- ${issues.join("\n- ")}`);
  return { wave, recipes, distribution };
}

async function ensureImage(supabase, wave, recipe) {
  const sourceWave = Number(recipe.imageWave) || wave;
  const imagePath = path.join(path.dirname(imageDirectory), `wave-${sourceWave}`, recipe.imageFile);
  const buffer = fs.readFileSync(imagePath);
  const digest = createHash("sha256").update(buffer).digest("hex");
  const folder = `originals/wave-${sourceWave}/${recipe.slug}`;
  const filename = `${digest}.webp`;
  const objectPath = `${folder}/${filename}`;
  const bucket = supabase.storage.from("recipe-images");
  const listing = await bucket.list(folder, { limit: 10, search: filename });
  if (listing.error) throw listing.error;
  if (!(listing.data || []).some((object) => object.name === filename)) {
    const upload = await bucket.upload(objectPath, buffer, {
      contentType: "image/webp",
      cacheControl: "31536000",
      upsert: false,
    });
    if (upload.error) throw upload.error;
  }
  return {
    imageUrl: bucket.getPublicUrl(objectPath).data.publicUrl,
    imagePath: objectPath,
    imageBytes: buffer.length,
  };
}

if (!fs.existsSync(inputPath)) throw new Error(`Catálogo não encontrado: ${inputPath}`);
const catalog = loadCatalog(inputPath);
const validated = await validateCatalog(catalog);
console.log(`Validação local aprovada: ${validated.recipes.length} receitas.`);
console.log(`Distribuição: ${JSON.stringify(validated.distribution)}`);

if (!apply) {
  console.log("Dry-run concluído sem alterações remotas. Use --apply para publicar.");
  process.exit(0);
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceKey) {
  throw new Error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios para publicar.");
}
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
const slugs = validated.recipes.map((recipe) => recipe.slug);
const existingResult = await supabase
  .from("recipes_br")
  .select("id,slug,is_published,source_name,rights_basis,image_url,image_storage_path,image_bytes,image_kind")
  .in("slug", slugs);
if (existingResult.error) throw existingResult.error;
const existingBySlug = new Map((existingResult.data || []).map((recipe) => [recipe.slug, recipe]));
for (const existing of existingBySlug.values()) {
  if (existing.source_name !== "TemAi Cozinha" || existing.rights_basis !== "temai_original") {
    throw new Error(`O slug ${existing.slug} já pertence a outro conteúdo.`);
  }
}

const rows = [];
for (const recipe of validated.recipes) {
  const existing = existingBySlug.get(recipe.slug);
  const image = existing?.is_published
    ? {
        imageUrl: existing.image_url,
        imagePath: existing.image_storage_path,
        imageBytes: existing.image_bytes,
      }
    : await ensureImage(supabase, validated.wave, recipe);
  const now = new Date().toISOString();
  rows.push({
    slug: recipe.slug,
    title: recipe.title,
    description: recipe.description,
    category: recipe.category,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    prep_minutes: recipe.prepMinutes,
    servings: recipe.servings,
    image_url: image.imageUrl,
    image_kind: "ai_generated",
    image_label: "",
    image_storage_path: image.imagePath,
    image_mime: "image/webp",
    image_bytes: image.imageBytes,
    image_checked_at: now,
    source_name: "TemAi Cozinha",
    source_url: `temai://original/${recipe.slug}`,
    rights_basis: "temai_original",
    rights_status: "cleared",
    rights_verified_at: now,
    attribution: "TemAi Cozinha",
    moderation_status: "approved",
    moderated_at: now,
    legacy_expires_at: null,
    is_published: existingBySlug.get(recipe.slug)?.is_published || false,
  });
  console.log(`Imagem pronta: ${recipe.title}`);
}

const alreadyPublished = [...existingBySlug.values()].filter((recipe) => recipe.is_published);
const rowsToStage = rows.filter((row) => !existingBySlug.get(row.slug)?.is_published);
let staged = [];
if (rowsToStage.length) {
  const upsert = await supabase
    .from("recipes_br")
    .upsert(rowsToStage, { onConflict: "slug" })
    .select("id,slug");
  if (upsert.error) throw upsert.error;
  staged = upsert.data || [];
}

const persisted = [...alreadyPublished, ...staged];
if (persisted.length !== validated.wave) {
  throw new Error(`Supabase persistiu ${persisted.length}/${validated.wave} receitas.`);
}

const ids = persisted.map((recipe) => recipe.id);
const cutover = await supabase.rpc("activate_curated_catalog_wave", {
  p_wave: validated.wave,
  p_recipe_ids: ids,
});
if (cutover.error) throw cutover.error;

const result = cutover.data?.[0];
console.log(
  `Onda ${validated.wave} ativada: ${result?.published_count || 0} publicadas, ${result?.retired_count || 0} antigas retiradas.`,
);

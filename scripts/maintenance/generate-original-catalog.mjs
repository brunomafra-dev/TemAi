import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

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
const overwrite = args.has("--overwrite");
const waveArg = process.argv.find((value) => value.startsWith("--wave="));
const inputArg = process.argv.find((value) => value.startsWith("--input="));
const outputArg = process.argv.find((value) => value.startsWith("--output="));
const wave = Number(waveArg?.split("=")[1] || 25);
if (![25, 100, 250].includes(wave)) throw new Error("Use --wave=25, --wave=100 ou --wave=250.");
const inputPath = inputArg ? path.resolve(inputArg.slice("--input=".length)) : "";
const outputPath = path.resolve(
  outputArg?.slice("--output=".length) || path.join("catalog-drafts", `wave-${wave}.json`),
);
if (apply && !inputPath) {
  throw new Error("--apply exige --input com um arquivo editorial revisado.");
}
if (!apply && fs.existsSync(outputPath) && !overwrite) {
  throw new Error(`O rascunho ${outputPath} já existe. Use --output ou --overwrite.`);
}

const target = {
  principais: 70,
  sobremesas: 45,
  lanches: 35,
  veggie: 35,
  massas: 25,
  bebidas: 20,
  kids: 20,
};
const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const openAiKey = process.env.OPENAI_API_KEY;
const textModel = process.env.OPENAI_IMPORT_MODEL || "gpt-5.4-mini";
const imageModel = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2";
const imageEnabled = /^(1|true|yes|on)$/i.test(process.env.AI_IMAGE_GENERATION_ENABLED || "");
if (!supabaseUrl || !serviceKey || !openAiKey) {
  throw new Error("Configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e OPENAI_API_KEY.");
}
const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function extractJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Resposta sem JSON.");
    return JSON.parse(match[0]);
  }
}

function outputText(payload) {
  if (typeof payload.output_text === "string") return payload.output_text;
  return (payload.output || [])
    .flatMap((item) => item.content || [])
    .map((item) => item.text || "")
    .join("\n");
}

async function openAiJson(prompt, maxOutputTokens = 5000) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${openAiKey}` },
    body: JSON.stringify({ model: textModel, input: prompt, max_output_tokens: maxOutputTokens }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || "Falha na OpenAI.");
  return extractJson(outputText(payload));
}

async function createImage(recipe) {
  if (!imageEnabled) return { url: "/icon.png", kind: "placeholder", label: "Imagem ilustrativa" };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${openAiKey}` },
      body: JSON.stringify({
        model: imageModel,
        size: "1024x1024",
        quality: "medium",
        output_format: "webp",
        n: 1,
        prompt: `Fotografia culinária quadrada realista de ${recipe.title}, coerente com ${recipe.ingredients.slice(0, 12).join(", ")}. Sem pessoas, texto, logos, marcas ou embalagens.`,
      }),
    });
    const payload = await response.json();
    const base64 = payload.data?.[0]?.b64_json;
    if (!response.ok || !base64) continue;
    const verify = await openAiJson(
      [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: `A imagem representa ${recipe.title} e seus ingredientes? Retorne {"confidence":0.0}. Penalize texto, marcas e pessoas.`,
            },
            { type: "input_image", image_url: `data:image/webp;base64,${base64}` },
          ],
        },
      ],
      100,
    );
    const confidence = Math.max(0, Math.min(1, Number(verify.confidence) || 0));
    if (confidence < 0.8) continue;
    const objectPath = `${recipe.slug}/${crypto.randomUUID()}.webp`;
    const upload = await supabase.storage
      .from("recipe-images")
      .upload(objectPath, Buffer.from(base64, "base64"), {
        contentType: "image/webp",
        cacheControl: "31536000, immutable",
        upsert: false,
      });
    if (upload.error) throw upload.error;
    return {
      url: supabase.storage.from("recipe-images").getPublicUrl(objectPath).data.publicUrl,
      kind: "ai_generated",
      label: "",
      path: objectPath,
      confidence,
    };
  }
  return { url: "/icon.png", kind: "placeholder", label: "Imagem ilustrativa" };
}

function waveDistribution() {
  const entries = Object.entries(target).map(([category, count]) => [
    category,
    Math.floor((count * wave) / 250),
  ]);
  let allocated = entries.reduce((sum, [, count]) => sum + count, 0);
  for (const entry of entries) {
    if (allocated >= wave) break;
    entry[1] += 1;
    allocated += 1;
  }
  return Object.fromEntries(entries);
}

const { data: current, error: currentError } = await supabase
  .from("recipes_br")
  .select("id,slug,title,category,rights_status,is_published")
  .eq("rights_status", "cleared");
if (currentError) throw currentError;
const existingTitles = new Set((current || []).map((recipe) => normalize(recipe.title)));
const desired = waveDistribution();
const generated = [];

if (inputPath) {
  if (!fs.existsSync(inputPath)) throw new Error(`Arquivo de revisão não encontrado: ${inputPath}`);
  const reviewed = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  if (Number(reviewed.wave) !== wave || !Array.isArray(reviewed.recipes)) {
    throw new Error("O arquivo revisado não corresponde à onda informada.");
  }
  const pending = reviewed.recipes.filter((recipe) => recipe.reviewStatus !== "approved");
  if (pending.length) {
    throw new Error(`${pending.length} receita(s) ainda não têm reviewStatus=approved.`);
  }

  for (const candidate of reviewed.recipes) {
    const category = String(candidate.category || "");
    if (!(category in target)) throw new Error(`Categoria inválida no arquivo revisado: ${category}`);
    const title = String(candidate.title || "")
      .trim()
      .slice(0, 160);
    const ingredients = Array.isArray(candidate.ingredients)
      ? candidate.ingredients
          .map(String)
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    const steps = Array.isArray(candidate.steps)
      ? candidate.steps
          .map(String)
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    const titleKey = normalize(title);
    if (!titleKey || existingTitles.has(titleKey)) throw new Error(`Título ausente ou duplicado: ${title}`);
    if (ingredients.length < 3 || steps.length < 2) throw new Error(`Receita incompleta: ${title}`);
    generated.push({
      slug: String(candidate.slug || `temai-${titleKey}-${crypto.randomUUID().slice(0, 8)}`).slice(0, 120),
      title,
      description: String(candidate.description || `Receita original TemAi de ${title}.`)
        .trim()
        .slice(0, 1000),
      category,
      ingredients,
      steps,
      prepMinutes: Math.max(1, Math.min(1440, Math.round(Number(candidate.prepMinutes) || 30))),
      servings: Math.max(1, Math.min(100, Math.round(Number(candidate.servings) || 4))),
      reviewStatus: "approved",
    });
    existingTitles.add(titleKey);
  }
} else {
  for (const [category, desiredCount] of Object.entries(desired)) {
    const currentCount = (current || []).filter(
      (recipe) => recipe.is_published && recipe.category === category,
    ).length;
    let missing = Math.max(0, desiredCount - currentCount);
    while (missing > 0) {
      const batchSize = Math.min(5, missing);
      const payload = await openAiJson(`
Crie ${batchSize} receitas originais para o catálogo próprio do TemAi, categoria ${category}, em português brasileiro.
Não adapte nem parafraseie sites, autores, marcas ou receitas famosas com texto distintivo. Use culinária doméstica segura,
medidas claras, ingredientes acessíveis, tempo realista e etapas completas com temperatura/ponto quando aplicável.
Evite títulos já existentes: ${[...existingTitles].slice(-200).join(", ")}.
Retorne apenas JSON: {"recipes":[{"title":"","description":"","ingredients":[""],"steps":[""],"prepMinutes":30,"servings":4}]}.
`);
      for (const candidate of Array.isArray(payload.recipes) ? payload.recipes : []) {
        const title = String(candidate.title || "")
          .trim()
          .slice(0, 160);
        const ingredients = Array.isArray(candidate.ingredients)
          ? candidate.ingredients
              .map(String)
              .map((item) => item.trim())
              .filter(Boolean)
          : [];
        const steps = Array.isArray(candidate.steps)
          ? candidate.steps
              .map(String)
              .map((item) => item.trim())
              .filter(Boolean)
          : [];
        const titleKey = normalize(title);
        if (!titleKey || existingTitles.has(titleKey) || ingredients.length < 3 || steps.length < 2) continue;
        const slug = `temai-${titleKey}-${crypto.randomUUID().slice(0, 8)}`.slice(0, 120);
        generated.push({
          slug,
          title,
          description: String(candidate.description || `Receita original TemAi de ${title}.`)
            .trim()
            .slice(0, 1000),
          category,
          ingredients,
          steps,
          prepMinutes: Math.max(1, Math.min(1440, Math.round(Number(candidate.prepMinutes) || 30))),
          servings: Math.max(1, Math.min(100, Math.round(Number(candidate.servings) || 4))),
          reviewStatus: "pending",
        });
        existingTitles.add(titleKey);
        missing -= 1;
        if (missing <= 0) break;
      }
    }
  }
}

console.log(`Onda ${wave}: ${generated.length} receitas novas preparadas.`);
if (!apply) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(
    outputPath,
    `${JSON.stringify(
      {
        wave,
        generatedAt: new Date().toISOString(),
        desired,
        reviewInstructions:
          'Revise cada receita e altere reviewStatus de "pending" para "approved" somente após aprovação editorial.',
        recipes: generated,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  console.log(`Rascunho completo salvo em ${outputPath}.`);
  console.log(
    `Após revisão editorial: npm run catalog:generate -- --wave=${wave} --input=${outputPath} --apply`,
  );
  process.exit(0);
}

for (const [category, desiredCount] of Object.entries(desired)) {
  const currentCount = (current || []).filter(
    (recipe) => recipe.is_published && recipe.category === category,
  ).length;
  const approvedCount = generated.filter((recipe) => recipe.category === category).length;
  if (currentCount + approvedCount < desiredCount) {
    throw new Error(
      `A revisão não completa a meta da categoria ${category}: ${currentCount + approvedCount}/${desiredCount}.`,
    );
  }
}

for (const recipe of generated) {
  const image = await createImage(recipe);
  const insert = await supabase
    .from("recipes_br")
    .insert({
      slug: recipe.slug,
      title: recipe.title,
      description: recipe.description,
      category: recipe.category,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
      prep_minutes: recipe.prepMinutes,
      servings: recipe.servings,
      image_url: image.url,
      image_kind: image.kind,
      image_label: image.label,
      image_storage_path: image.path || null,
      source_name: "TemAi Cozinha",
      source_url: `temai://original/${recipe.slug}`,
      rights_basis: "temai_original",
      rights_status: "cleared",
      rights_verified_at: new Date().toISOString(),
      attribution: "TemAi Cozinha",
      moderation_status: "approved",
      moderated_at: new Date().toISOString(),
      is_published: true,
    })
    .select("id")
    .single();
  if (insert.error) throw insert.error;

  const legacy = await supabase
    .from("recipes_br")
    .select("id")
    .eq("category", recipe.category)
    .eq("rights_status", "legacy_transition")
    .eq("is_published", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (legacy.data) {
    await supabase.from("recipe_replacements").upsert({
      legacy_recipe_id: legacy.data.id,
      replacement_recipe_id: insert.data.id,
      reason: `safe_catalog_wave_${wave}`,
    });
    await supabase
      .from("recipes_br")
      .update({ is_published: false, rights_status: "blocked" })
      .eq("id", legacy.data.id);
  }
  console.log(`Publicado: ${recipe.title}`);
}

console.log(`Onda ${wave} concluída. Execute npm run audit:recipes e npm run audit:recipe-media.`);

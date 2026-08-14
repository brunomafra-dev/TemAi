import fs from "node:fs";
import path from "node:path";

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

const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) throw new Error("Configure Supabase para auditar imagens.");

const response = await fetch(
  `${url}/rest/v1/recipes_br?select=slug,image_url,image_kind,image_mime,image_bytes&is_published=eq.true&rights_status=eq.cleared`,
  { headers: { apikey: key, Authorization: `Bearer ${key}` } },
);
if (!response.ok) throw new Error(`Falha no Supabase: ${await response.text()}`);
const recipes = await response.json();
const failures = [];
const storageHost = new URL(url).hostname;

for (const recipe of recipes) {
  if (!recipe.image_url) {
    failures.push(`${recipe.slug}: imagem ausente`);
    continue;
  }
  if (recipe.image_url.startsWith("/")) continue;
  let imageUrl;
  try {
    imageUrl = new URL(recipe.image_url);
  } catch {
    failures.push(`${recipe.slug}: URL inválida`);
    continue;
  }
  if (imageUrl.hostname !== storageHost) {
    failures.push(`${recipe.slug}: hotlink externo (${imageUrl.hostname})`);
    continue;
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const head = await fetch(imageUrl, { method: "HEAD", signal: controller.signal });
    clearTimeout(timeout);
    if (!head.ok) failures.push(`${recipe.slug}: HTTP ${head.status}`);
    const mime = head.headers.get("content-type") || "";
    if (!mime.startsWith("image/")) failures.push(`${recipe.slug}: MIME ${mime || "ausente"}`);
    const bytes = Number(head.headers.get("content-length") || 0);
    if (bytes > 5 * 1024 * 1024) failures.push(`${recipe.slug}: imagem maior que 5 MB`);
  } catch (error) {
    failures.push(`${recipe.slug}: timeout ou rede (${error instanceof Error ? error.name : "erro"})`);
  }
}

console.log(JSON.stringify({ checked: recipes.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;

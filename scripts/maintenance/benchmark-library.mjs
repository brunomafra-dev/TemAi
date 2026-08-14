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
if (!url || !key) throw new Error("Configure Supabase para medir a Biblioteca.");
const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

async function request(endpoint, body) {
  const started = performance.now();
  const response = await fetch(`${url}/rest/v1/rpc/${endpoint}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  await response.arrayBuffer();
  if (!response.ok) throw new Error(`${endpoint}: HTTP ${response.status}`);
  return performance.now() - started;
}

function percentile(values, ratio) {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * ratio) - 1)];
}

await request("search_recipes_br_v2", {
  p_query: "arroz",
  p_page: 1,
  p_page_size: 12,
  p_seed: "warm",
  p_include_legacy: true,
});
await request("get_popular_recipes_br_v2", { p_limit: 8, p_include_legacy: true });
const search = [];
const popular = [];
for (let index = 0; index < 20; index += 1) {
  search.push(
    await request("search_recipes_br_v2", {
      p_query: index % 2 ? "bolo" : "arroz",
      p_page: 1,
      p_page_size: 12,
      p_seed: `bench-${index}`,
      p_include_legacy: true,
    }),
  );
  popular.push(await request("get_popular_recipes_br_v2", { p_limit: 8, p_include_legacy: true }));
}
const result = {
  searchP95Ms: Number(percentile(search, 0.95).toFixed(1)),
  popularP95Ms: Number(percentile(popular, 0.95).toFixed(1)),
  samples: 20,
};
console.log(JSON.stringify(result, null, 2));
if (result.searchP95Ms >= 800) process.exitCode = 1;

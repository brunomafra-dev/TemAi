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

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios.");
const supabase = createClient(url, key, { auth: { persistSession: false } });
const now = new Date().toISOString();

const [expiredDrafts, failedUploads] = await Promise.all([
  supabase.from("recipe_import_jobs").select("id,storage_path").neq("status", "saved").lte("expires_at", now),
  supabase
    .from("recipe_import_jobs")
    .select("id,storage_path")
    .eq("status", "failed")
    .lte("retry_until", now),
]);
if (expiredDrafts.error) throw expiredDrafts.error;
if (failedUploads.error) throw failedUploads.error;
const jobs = new Map([...expiredDrafts.data, ...failedUploads.data].map((job) => [job.id, job]));
const paths = [...jobs.values()].map((job) => job.storage_path).filter(Boolean);
for (let offset = 0; offset < paths.length; offset += 100) {
  const remove = await supabase.storage.from("recipe-imports").remove(paths.slice(offset, offset + 100));
  if (remove.error) throw remove.error;
}
const expire = await supabase.rpc("expire_legacy_recipes_and_imports");
if (expire.error) throw expire.error;
console.log(JSON.stringify({ importObjectsRemoved: paths.length, database: expire.data }, null, 2));

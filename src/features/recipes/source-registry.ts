import "server-only";
import { getSupabaseServiceRoleClient } from "@/lib/supabase-admin";

export type ClearedRecipeSource = {
  id: string;
  hostname: string;
  displayName: string;
  licenseKind: "written_license" | "open_license" | "user_grant";
  attribution?: string;
  imagePermission: boolean;
};

export async function requireClearedRecipeSource(url: URL): Promise<ClearedRecipeSource> {
  const hostname = url.hostname.toLowerCase();
  const supabase = getSupabaseServiceRoleClient();
  const { data, error } = await supabase
    .from("recipe_sources")
    .select("id,hostname,display_name,license_kind,attribution,image_permission")
    .eq("hostname", hostname)
    .eq("is_active", true)
    .eq("text_permission", true)
    .not("verified_at", "is", null)
    .maybeSingle();

  if (error || !data) {
    throw new Error("Fonte não cadastrada, inativa ou sem permissão verificada para o texto.");
  }

  if (!["written_license", "open_license", "user_grant"].includes(data.license_kind)) {
    throw new Error("A licença desta fonte ainda não foi liberada para importação.");
  }

  return {
    id: data.id,
    hostname: data.hostname,
    displayName: data.display_name,
    licenseKind: data.license_kind,
    attribution: data.attribution || undefined,
    imagePermission: Boolean(data.image_permission),
  } as ClearedRecipeSource;
}

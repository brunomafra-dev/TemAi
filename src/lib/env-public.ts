function enabledByDefault(value: string | undefined): boolean {
  return !["0", "false", "no", "off"].includes((value || "true").trim().toLowerCase());
}

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "",
  socialImportEnabled: enabledByDefault(process.env.NEXT_PUBLIC_SOCIAL_IMPORT_ENABLED),
  pantryEnabled: enabledByDefault(process.env.NEXT_PUBLIC_PANTRY_ENABLED),
};

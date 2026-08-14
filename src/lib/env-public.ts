export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "",
  socialImportEnabled: process.env.NEXT_PUBLIC_SOCIAL_IMPORT_ENABLED === "true",
  pantryEnabled: process.env.NEXT_PUBLIC_PANTRY_ENABLED === "true",
};

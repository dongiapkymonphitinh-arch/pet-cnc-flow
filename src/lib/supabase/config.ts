export interface SupabaseEnv {
  url: string;
  anonKey: string;
  configured: boolean;
}

export function getSupabaseEnv(): SupabaseEnv {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

  const isPlaceholder =
    !url ||
    !anonKey ||
    url.includes("your-project-id") ||
    anonKey.includes("your-supabase-anon-key");

  return {
    url: url || "https://placeholder.supabase.co",
    anonKey: anonKey || "placeholder-anon-key",
    configured: !isPlaceholder,
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv().configured;
}

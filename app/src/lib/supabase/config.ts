// Reads the project URL and the anon key for this environment. Local development reads app/.env.development.local;
// a hosted build reads its platform settings. The service role key is never read in this app.
export function getSupabaseConfig(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY for this environment. See docs/environments.md.');
  }
  return { url, anonKey };
}

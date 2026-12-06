// Public Supabase project configuration.
// The publishable key is intended for browser use.
// Database access must remain protected by Row Level Security policies.
window.CBC_SUPABASE_URL = "https://gomlswynvddpbbpojzzc.supabase.co";
window.CBC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_SHfS0r6VgCuP-g0e0Butlw_3Iuc46sT";

if (window.supabase && window.CBC_SUPABASE_URL && window.CBC_SUPABASE_PUBLISHABLE_KEY) {
  window.cbcSupabase = window.supabase.createClient(
    window.CBC_SUPABASE_URL,
    window.CBC_SUPABASE_PUBLISHABLE_KEY
  );
}

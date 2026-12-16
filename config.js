// Alicia Pay settings.
// 1. SUPABASE_URL is your project URL.
// 2. SUPABASE_ANON_KEY is the PUBLIC "anon" (or "publishable") key:
//    Supabase dashboard -> Project Settings -> API. It is safe to ship in a browser because the database
//    is locked down with row-level security (see sql/schema.sql). NEVER put the service_role / secret key here.
window.ALICIA_CONFIG = {
  SUPABASE_URL: "https://nzixgzguhqfhnhdmhkew.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_a3XMZKM8O3gGqYbF3c5uog_k0j1kOAC",
};

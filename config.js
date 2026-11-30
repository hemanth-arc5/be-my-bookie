// Public browser config. The anon/publishable key is SAFE to expose (Row Level
// Security protects the data). NEVER put the service_role key or any Razorpay
// secret here — those live only in Supabase (SQL + Edge Function secrets).
window.BOOKIE_CONFIG = {
  SUPABASE_URL: "https://YOUR-PROJECT-REF.supabase.co",
  SUPABASE_ANON_KEY: "YOUR-ANON-OR-PUBLISHABLE-KEY"
};

# Integrations

External provider adapters live here and are called by services or route handlers. Supabase token lifecycle is handled by the shared `src/api/auth.js` gatekeeper copied and adapted from music-migrate. `src/db/supabase-store.js` owns PostgREST access and uses user JWTs for RLS-scoped operations. Stripe requests and webhook signatures are isolated under `payments/`.

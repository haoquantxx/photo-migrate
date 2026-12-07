# API Routes — photo-migrate

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service health (Supabase, AI, Stripe configuration status) |
| `POST` | `/api/auth/signup` | Create a Supabase Auth account |
| `POST` | `/api/auth/signin` | Sign in with Supabase Auth |
| `POST` | `/api/auth/signout` | Sign out and clear session cookies |
| `GET` | `/api/me` | Current user profile and recent transfer logs |
| `POST` | `/api/transfers` | Save a verified photo transfer record to Supabase |
| `GET` | `/api/jobs` | List background verification jobs |
| `POST` | `/api/jobs` | Enqueue a background verification job for `src/worker.js` |
| `GET` | `/api/billing/status` | Check signed-in user's paid subscription status from Supabase `subscriptions` |
| `POST` | `/api/billing/checkout` | Create a Stripe Checkout subscription session |
| `POST` | `/api/billing/webhook` | Receive Stripe webhooks and persist subscription status to Supabase |
| `POST` | `/api/bugs` | Submit a bug report (also aliased at `/api/support/native-tickets`) |
| `POST` | `/api/chat` | Ask the AI Support Assistant via `src/ai/index.js` (also aliased at `/api/support/chat`) |

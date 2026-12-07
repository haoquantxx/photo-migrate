# Database Setup — Photo Migrate

This guide walks through setting up **Supabase (PostgreSQL)** as the system of record for **Photo Migrate**. Your actual photos and videos always stay on your Mac — the database stores only lightweight account, transfer-log, subscription, and support metadata.

---

## 1. Why We Need a Database

Even though the native Mac toolkit copies and SHA-256 verifies your iPhone camera roll locally, Photo Migrate needs Supabase to:
- **Know who is a paid user** (`public.subscriptions` updated by Stripe webhooks).
- **Store transfer audit logs** (`public.transfers`) so users can track verified imports over time.
- **Store bug reports and AI support chats** (`public.support_tickets`).
- **Track background verification jobs** (`public.photo_jobs`) run by `src/worker.js`.

---

## 2. Create Your Supabase Project

1. Go to [supabase.com](https://supabase.com) and click **New Project**.
2. Name the project `photo-migrate`.
3. Set a strong database password and choose your region.

---

## 3. Apply the Schema (`supabase/schema.sql`)

1. Open **SQL Editor** in Supabase.
2. Paste [`supabase/schema.sql`](../supabase/schema.sql) and click **Run**.

### Core Tables Created
| Table | Purpose | Access Rule (RLS) |
|---|---|---|
| `public.subscriptions` | Tracks paid vs. free status (`active`, `trialing`, `canceled`, `inactive`) | Authenticated users can `SELECT` their own row; server writes via Stripe webhook |
| `public.transfers` | Records verified iPhone-to-Mac transfer labels and timestamps | Scoped to `auth.uid() = user_id` |
| `public.support_tickets` | Stores dashboard bug reports (`POST /api/bugs`) and support chat logs (`POST /api/chat`) | Scoped to `auth.uid() = user_id` |
| `public.photo_jobs` | Background verification jobs claimed by `src/worker.js` | Scoped to `auth.uid() = user_id` |

---

## 4. Security & Network Restrictions

1. **Row-Level Security (RLS):** Enabled and forced on every table.
2. **Architecture Rule #2:** `src/api/routes.js` never touches Supabase directly — it calls `src/services/*`, which calls `src/db/supabase-store.js`.
3. **Network Restrictions:** In Supabase **Settings → Database → Network Restrictions**, restrict direct Postgres connections to your local Mac and production VPS IPs.

---

## 5. Connect Your Local App (`.env`)

`photo-migrate/.env` is linked to your shared master `/Users/hao/Desktop/.env`. Confirm these keys are present:

```bash
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-publishable-or-anon-key
SUPABASE_SECRET_KEY=your-secret-or-service-role-key

STRIPE_SECRET_KEY=sk_live_or_test_...
STRIPE_PRICE_ID=price_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

---

## 6. Verify Everything Works

```bash
cd "/Users/hao/Desktop/all my projects/photo-migrate"
npm test
npm run dev      # Web portal + API (src/server.js)
npm run worker   # Verification worker (src/worker.js)
```

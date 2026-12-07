# Database

Set up Supabase Postgres with Row-Level Security (RLS) for transfers, support tickets, paid subscriptions, and verification jobs, and connect it via `src/db/supabase-store.js`.

By the end of this page every user table enforces `auth.uid() = user_id` in Postgres and only server-side webhooks can write subscription status.

---

### Run `supabase/schema.sql`

Open Supabase **SQL Editor**, paste [`supabase/schema.sql`](../../supabase/schema.sql), and click **Run**.

Tables created:
- `public.transfers` — Transfer labels and statuses per user.
- `public.support_tickets` — Bug reports (`kind = 'bug'`) and AI support chats (`kind = 'chat'`).
- `public.subscriptions` — Paid user status (`active`, `trialing`, `canceled`, `inactive`).
- `public.photo_jobs` — Background verification jobs for `src/worker.js`.

### Build `src/db/supabase-store.js`

This is the **only** file that sends PostgREST calls to Supabase:
- `listTransfers(actor)` and `addTransfer(actor, label)` send the signed-in user's JWT so Postgres RLS filters rows automatically.
- `saveSubscription(userId, customerId, subscriptionId, status)` runs server-side with `SUPABASE_SECRET_KEY` in `apikey` (never as a JWT Bearer token when using `sb_secret_...`).
- `getSubscription(actor)` lets the signed-in user read whether they are paid.

---

## Check

Run the database & RLS tests:

```bash
cd "/Users/hao/Desktop/all my projects/photo-migrate"
node --test tests/photo-migrate.test.js
```

You should see:
- `✔ PostgREST uses the signed-in JWT and user id filter for transfer reads`
- `✔ server-only subscription writes use a secret key without treating it as a JWT`
- `✔ user-owned tables enable and force row-level security`

---

**Previous:** [← Project setup](02-project-setup.md) · **Next:** [Auth, billing & services →](04-auth-and-billing.md)

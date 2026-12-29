# Chronological Build Journal — Photo Migrate (From Empty Folder to Finished App)

> **How to read this notebook:** Read it top to bottom like sitting next to a human developer building **Photo Migrate** from zero. Whenever we start typing **File A** and realize *"Wait — File A needs File B first!"*, we **pause File A**, build **File B** (explaining every function as we type it), and then **return to File A** to wire it in.

---

## Session 1: Empty Folder & Starting `src/server.js`

1. **Create `package.json`, `.gitignore`, and `.env` link**
   - Run `mkdir photo-migrate && cd photo-migrate`, add `dev`, `start`, `worker`, `test` scripts to `package.json`, and link `.env -> ../.env`.

2. **Open `src/server.js` (Attempt #1) — Hit Roadblock #1 (`src/lib/`)**
   - Line 1 of `server.js` needs to load `.env`. Line 10 needs to send JSON errors and remember which user is logged in across nested async calls.
   - **Pause `src/server.js` → Build our 3 `src/lib/` helpers:**
     - **`src/lib/config.js`:** `loadEnv(file)` — Reads `.env` into `process.env` with zero npm dependencies.
     - **`src/lib/http.js`:** `readBody(req, maxBytes)`, `readJson(req, maxBytes)`, `sendJson(res, status, value, headers)`, `cookies(req)`, `cookie(name, value, opts)`, `checkOrigin(req)`.
     - **`src/lib/context.js`:** `run(session, fn)` and `currentSession()` (Node `AsyncLocalStorage` so deep database functions know the active user).

---

## Session 2: Database First (`supabase/schema.sql` → `src/db/supabase-store.js`)

3. **Jump back to `src/server.js` — Hit Roadblock #2 (Where do transfers & paid plans live?)**
   - **Pause `src/server.js` → Write `supabase/schema.sql`** and run it in Supabase SQL Editor. Creates `transfers`, `support_tickets`, `subscriptions`, and `photo_jobs`, all with `ENABLE` + `FORCE ROW LEVEL SECURITY`.

4. **Build `src/db/supabase-store.js` (11 functions)**
   - Inside `createSupabaseStore(options)`:
     1. `getConfig()` — Reads `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`.
     2. `actorOrCurrent(actor)` & `actorId(actor)` — Resolves the user UUID from explicit param or `currentSession()` (from Step 2!).
     3. `rest(resource, options, actor, useServiceRole)` — Sends PostgREST requests (user JWT for RLS reads/writes; secret key in `apikey` for server-only subscription writes).
     4. `listTransfers(actor)` & `addTransfer(actor, label)` — Reads/writes `public.transfers`.
     5. `addTicket(actor, { kind, message, contact, reply })` — Inserts bug reports and chat transcripts into `public.support_tickets`.
     6. `getSubscription(actor)` & `saveSubscription(userId, customerId, subscriptionId, status)` — Checks and updates who is a paid user in `public.subscriptions`.
     7. `status()` — Reports whether Supabase is configured.

---

## Session 3: Authentication & CSRF (`src/api/auth.js`)

5. **Jump back to `src/server.js` — Hit Roadblock #3 (Login & Security)**
   - Before any route runs, we must authenticate the user and block CSRF attacks on `POST` calls.
   - **Pause `src/server.js` → Build `src/api/auth.js`** (46 functions, matching `music-migrate`):
     - Helpers: `setFetchForTests`, `getFetch`, `randomToken`, `parseCookies`, `timingSafeEqualString`, `clientIp`, `appBase`, `serializeCookie`, `appendCookies`, `clearAuthCookies`, `authConfig`, `accountsConfigured`, `limitsFromEnv`, `createRateLimiter` + `consume`, `isUuid`, `publicUser`, `safeNext`, `validEmail`, `passwordError`, `readJson`.
     - Inside `createAuth()`: `limit`, `authFetch`, `userFromPayload`, `sessionCookies`, `rotateCsrf`, `ensureCsrf`, `csrfOk`, `needsCsrf`, `clearUserState`, `fetchUser`, `refreshSession`, `resolveUser`, `bindUser`, `sendAuth`, `handleSignup`, `handleSignin`, `handleSignout`, `handleForgot`, `handleReset`, `handleRefresh`, `handleExchange`, `handleConfirm`, `handleSession`, and `beforeRoute(...)` (which protects `PROTECTED` routes while leaving `/api/bugs` and `/api/billing/webhook` open where appropriate).

---

## Session 4: Building `src/api/routes.js` — Pausing for Integrations, AI, Storage & Services!

6. **Open `src/api/routes.js` — Hit Roadblock #4 (Architecture Rule #2!)**
   - Rule #2 says `routes.js` must NEVER touch `src/db/`, Stripe, or OpenAI directly — it only calls `src/services/*`.
   - **Pause `src/api/routes.js` → First build the 3 leaf modules:**
     - **`src/integrations/payments/stripe.js`:** `checkout(user, origin)` (creates Stripe Checkout link) and `verifyWebhook(raw, signatureHeader)` (HMAC-SHA256 verification).
     - **`src/storage/checksum.js`:** `sha256Buffer(buffer)`, `sha256File(filePath)` (streams big files safely), `readLocalJson(filename, fallback)`, `writeLocalJson(filename, data)`.
     - **`src/ai/model-client.js` → `src/ai/support.js` → `src/ai/index.js`:**
       - `model-client.js`: `settings()`, `requestJson(url, options, label)`, `outputText(provider, response)`, `generate(system, prompt)`.
       - `support.js`: `answer(question)` (adds Photo Migrate support instructions).
       - `index.js`: `generateText({ provider, prompt, system })` (single `switch` for `openai`, `anthropic`, `gemini`).

7. **Now build the 4 Service files in `src/services/`:**
   - **`src/services/transfers.js`:** `listTransfers(user)`, `recordTransfer(user, label)`, `isDatabaseConfigured()`.
   - **`src/services/billing.js`:** `getBillingStatus(user)`, `createCheckout(user, origin)` (blocks duplicate active checkout), `processWebhook(raw, signature)` (calls `stripe.verifyWebhook` → `supabase.saveSubscription`).
   - **`src/services/support.js`:** `validEmail`, `submitBug(user, body)`, `chatWithSupport(user, rawMessage)` (calls `src/ai/index.js` + logs ticket).
   - **`src/services/jobs.js`:** `enqueueJob(user, { label, archivePath })`, `listJobs(user)`.

8. **Now build the Background Worker (`src/jobs/handlers/verify-transfer.js` → `src/worker.js`):**
   - `verify-transfer.js`: `handleVerifyTransfer(job)` (hashes archive with `sha256File()` if present).
   - `worker.js`: `runOnce()`, `startWorker({ intervalMs })` (`tick` runs every 3 seconds).

9. **Jump back and finish `src/api/routes.js` AND `src/server.js`!**
   - **`src/api/routes.js`:** `limited(req, res, bucket, max)`, `currentUser()`, `handle(req, res, url)` (wires `/api/health`, `/api/me`, `/api/transfers`, `/api/jobs`, `/api/bugs`, `/api/chat`, `/api/billing/checkout`, `/api/billing/status` to `src/services/*`), and `webhook(req, res)`.
   - **`src/server.js`:** `startServer()` — Runs `auth.beforeRoute`, redirects `/signin` & `/signup`, calls `api.webhook` / `api.handle`, and serves allowlisted files from `public/` with strict CSP headers.

---

## Session 5: Website (`public/`) & Verification (`tests/`)

10. **Build CSS & HTML (`public/`):**
    - `css/landing.css`, `css/auth.css`, `css/app.css` (shared `music-migrate` design tokens + bug modal & floating chat styles).
    - `index.html` + `js/landing.js` (Marketing, 3-step flow, Pricing & Mac Toolkit download).
    - `auth.html` + `js/auth-ui.js` (`escapeHtml`, `authFetch`, `renderMenu`, `message`, `renderAuth`, `signOut`, `onSubmit`, `readHashSession`, `boot`, `mode`).
    - `dashboard.html` + `js/dashboard.js` (`request`, `showRecords`, `init`, `toggle` — transfer form, Stripe checkout + live plan status, inline + floating AI support chat, and Bug Report modal).
    - `setup.html`, `privacy.html`, `terms.html`.
11. **Run `npm test`** → **11/11 tests passing** (including automated enforcement of Architecture Rule #2 and RLS!).

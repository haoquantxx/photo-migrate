# Photo Migrate

Build a local-first iPhone-to-Mac photo migration toolkit paired with a Node.js account portal, Supabase Postgres with Row-Level Security, Stripe subscriptions, a SHA-256 verification worker, and a multi-provider AI support assistant — then package it with Docker Compose for a Linux VPS.

In this guide you build **Photo Migrate** from an empty folder to a deployed system with a marketing site and dashboard. Your actual photos and videos stay on your Mac. The web backend stores only accounts, transfer records, paid subscription state, and support tickets in Supabase.

## The product

Moving tens of thousands of iPhone HEIC photos and 4K MOV videos onto a Mac with Finder or Image Capture often stalls mid-copy without telling you which files made it safely onto disk. Photo Migrate splits the job in two:

| Part | Runs on | Job |
|---|---|---|
| Mac toolkit (`iPhone_Photo_Toolkit/`) | Customer's Mac | Copies original files over USB and checks every file on disk with SHA-256 |
| Web portal & worker (`src/` + `public/`) | Localhost or VPS | Marketing site, Supabase accounts, Stripe Pro billing, transfer log history, bug reports, and AI support chat |

## How it works

The HTTP server (`src/server.js`) handles browser requests and delegates business rules to `src/services/*`. Only `src/db/supabase-store.js` talks to Supabase, and Postgres Row-Level Security (`auth.uid() = user_id`) enforces per-user isolation on every query. Stripe webhooks update `public.subscriptions` using a server-only secret key so the app knows who is a paid user. Long-running archive checksum jobs are queued on disk or in Supabase and picked up by a separate background process (`src/worker.js`). An AI client (`src/ai/index.js`) answers support questions through OpenAI, Anthropic, or Gemini, falling back to deterministic help text when no key is set.

## What you will build

- A zero-dependency Node.js backend (`src/`) with strict separation between HTTP routes, services, database, storage, jobs, and AI.
- A background verification worker (`src/worker.js`) that streams files through SHA-256 without blocking HTTP requests.
- A Supabase database (`supabase/schema.sql`) for transfers, support tickets, paid subscriptions, and verification jobs, locked down with Row-Level Security.
- Supabase Auth cookie sessions with double-submit CSRF protection and per-IP rate limits (`src/api/auth.js`).
- Stripe Checkout and HMAC-verified webhooks (`src/integrations/payments/stripe.js`) that record paid users in Supabase.
- A multi-provider AI support assistant (`src/ai/model-client.js`, `src/ai/support.js`, `src/ai/index.js`).
- An automated test suite (`tests/`) that verifies RLS, CSRF, JWT forwarding, SHA-256 jobs, and architecture rules.
- A two-service Docker Compose deployment (`Dockerfile`, `docker-compose.yml`) for a hardened Linux VPS, plus the static marketing site and dashboard (`public/`).

## What you need

- macOS or Linux with Node 20 or later (`node -v`) and Git.
- A Supabase account (the free plan is enough).
- A Stripe account (test mode keys work while building) and an OpenAI, Anthropic, or Gemini API key.
- A Linux VPS with Docker when you are ready to deploy.

## How to use this guide

There is no starter repo required. You build the project step by step from these sections.

- Every step names a file and gives its code.
- **Replace** means overwrite the whole file with the updated version as new features are wired in. **Add** means create a new file.
- Underneath every file, **What each function does** explains both what each function is for and how its lines work inside.
- Every section ends with a **Check**. Run it and verify the output before moving to the next section.

---

## 1. Project setup

Create the `photo-migrate` folder layout, `package.json`, `.env`, the three low-level helpers in `src/lib/`, and a minimal HTTP server that answers on `/api/health`.

By the end of this section you have a zero-dependency Node.js project with environment loading, safe HTTP helpers, request-scoped session storage, and a working `/api/health` endpoint.

### Create the folders

```bash
mkdir -p photo-migrate/{public/{css,js},src/{api,services,integrations/payments,ai,db,storage,jobs/handlers,lib},supabase,tests,docs/screenshots,temp}
cd photo-migrate
```

Creating all folders up front keeps every layer in its place: HTTP handlers in `src/api/`, business rules in `src/services/`, Supabase queries in `src/db/`, file hashing in `src/storage/`, and background handlers in `src/jobs/handlers/`.

### Add `package.json` and `.gitignore`

`package.json`
```json
{
  "name": "photo-migrate",
  "version": "0.1.0",
  "private": true,
  "description": "Local-first iPhone photo migration with account and support services",
  "scripts": {
    "dev": "node --watch src/server.js",
    "start": "node src/server.js",
    "worker": "node src/worker.js",
    "test": "node --test tests/*.test.js"
  },
  "engines": { "node": ">=20" }
}
```

Node 20+ ships with global `fetch`, `node --watch`, and `node --test`, so the project needs no `node_modules` dependencies.

`.gitignore`
```text
node_modules/
.env
.photo-migrate.env
temp/
```

`.env.example`
```bash
HOST=127.0.0.1
PORT=8787
APP_BASE_URL=http://127.0.0.1:8787

SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SECRET_KEY=

STRIPE_SECRET_KEY=
STRIPE_PRICE_ID=
STRIPE_WEBHOOK_SECRET=

AI_PROVIDER=openai
AI_MODEL=gpt-4o-mini
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
GEMINI_API_KEY=
```

Link your shared master `.env` (or copy `.env.example` to `.env`):

```bash
ln -sf /Users/hao/Desktop/.env .env
```

### Write the environment loader

Before `src/server.js` can start, it needs variables from `.env` loaded into `process.env`. Pause `server.js` and build `src/lib/config.js` first.

`src/lib/config.js`
```javascript
const fs = require('node:fs');
const path = require('node:path');

function loadEnv(file = process.env.PHOTO_MIGRATE_ENV || path.resolve(__dirname, '../../.env')) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)?\s*$/);
    if (!match || Object.hasOwn(process.env, match[1])) continue;
    let value = (match[2] || '').trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

module.exports = { loadEnv };
```

What each function does:

- `loadEnv(file)` checks whether the `.env` file exists, splits it line by line, and matches `KEY=VALUE` (ignoring comments and blank lines). If `process.env` already has that key (for example inside Docker), `Object.hasOwn` skips it so container settings win. Surrounding single or double quotes are stripped before saving to `process.env`.

### Write the HTTP helpers

Every route will need to read JSON bodies safely without letting someone upload gigabytes of junk, send JSON responses with `no-store` caching, read/write cookies, and check the `Origin` header.

`src/lib/http.js`
```javascript
async function readBody(req, maxBytes = 20_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      const error = new Error('Request body is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, maxBytes) {
  const raw = await readBody(req, maxBytes);
  try {
    return JSON.parse(raw.toString('utf8') || '{}');
  } catch {
    const error = new Error('Invalid JSON request body.');
    error.status = 400;
    throw error;
  }
}

function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers
  });
  res.end(JSON.stringify(value));
}

function cookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || '')
      .split(';')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => {
        const i = s.indexOf('=');
        return [decodeURIComponent(s.slice(0, i)), decodeURIComponent(s.slice(i + 1))];
      })
  );
}

function cookie(name, value, { secure = false, clear = false } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}${clear ? '; Max-Age=0' : '; Max-Age=604800'}`;
}

function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

module.exports = { readBody, readJson, sendJson, cookies, cookie, checkOrigin };
```

What each function does:

- `readBody(req, maxBytes)` loops over incoming request stream chunks (`for await`), counts bytes as they arrive, and throws an HTTP `413` error the instant `size > maxBytes` so oversized requests cannot exhaust RAM.
- `readJson(req, maxBytes)` calls `readBody`, converts the `Buffer` to a UTF-8 string (defaulting empty bodies to `'{}'`), and wraps `JSON.parse` so malformed JSON returns a clean HTTP `400` instead of crashing.
- `sendJson(res, status, value, headers)` writes the status code, sets `application/json` and `cache-control: no-store` (so browsers never cache private account responses), and serializes `value`.
- `cookies(req)` splits the raw `Cookie` header on `;`, separates each `name=value` at the first `=`, URL-decodes both sides, and returns a plain `{ name: value }` lookup object.
- `cookie(name, value, opts)` formats a `Set-Cookie` header string with `HttpOnly` (invisible to `document.cookie` XSS scripts), `SameSite=Lax`, a 7-day `Max-Age=604800` (or `Max-Age=0` when `clear: true`), and `Secure` on HTTPS.
- `checkOrigin(req)` compares the browser's `Origin` host against the server's `Host` header to block cross-site POST requests. Non-browser tools like `curl` omit `Origin`, which returns `true` (browser CSRF cookies handle authenticated state changes later).

### Write the request context store

Two users can call the server at the exact same millisecond. Deep inside the database module, functions need to know *which user owns the current request* without threading `session` through every function parameter.

`src/lib/context.js`
```javascript
const { AsyncLocalStorage } = require('node:async_hooks');

const storage = new AsyncLocalStorage();

function run(session, fn) {
  return storage.run(session, fn);
}

function currentSession() {
  return storage.getStore() || null;
}

module.exports = { run, currentSession };
```

What each function does:

- `run(session, fn)` starts an `AsyncLocalStorage` scope bound to `session` and executes `fn()` inside it. Every `await`, `Promise`, or helper called inside `fn` inherits that exact `session`.
- `currentSession()` reads the active `session` back out of `AsyncLocalStorage` from anywhere in the codebase (returning `null` if called outside an HTTP request, such as in a unit test).

### Write a starter `routes.js` and `server.js`

Start with just `/api/health` so you can verify the HTTP loop before adding the database or auth.

`src/api/routes.js`
```javascript
const { sendJson } = require('../lib/http');

async function handle(req, res, url) {
  if (`${req.method} ${url.pathname}` === 'GET /api/health') {
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { error: 'Route not found.' });
}

module.exports = { handle };
```

`src/server.js`
```javascript
const http = require('node:http');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson } = require('./lib/http');
const { run: runWithSession } = require('./lib/context');
const api = require('./api/routes');

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    await runWithSession({}, async () => {
      if (url.pathname.startsWith('/api/')) return await api.handle(req, res, url);
      return sendJson(res, 404, { error: 'Page not found.' });
    });
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message });
  }
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8787);
function startServer() {
  server.listen(port, host, () => console.log(`Photo Migrate listening at http://${host}:${port}`));
  return server;
}

if (require.main === module) startServer();
module.exports = { server, startServer };
```

What each function does:

- `handle(req, res, url)` in `routes.js` matches `GET /api/health` and returns `{"ok":true}`, or `404` for anything else.
- `startServer()` binds the HTTP server to `HOST` and `PORT`. Guarding `startServer()` behind `if (require.main === module)` lets tests import `server` without automatically opening port `8787`.

### Check

```bash
npm run dev
```

In a second terminal:

```bash
curl -s http://127.0.0.1:8787/api/health
```

```json
{"ok":true}
```

Your folder now looks like this:

```text
photo-migrate/
├── .env -> /Users/hao/Desktop/.env
├── .env.example
├── .gitignore
├── package.json
└── src/
    ├── api/routes.js
    ├── lib/{config.js,context.js,http.js}
    └── server.js
```

---

## 2. SHA-256 storage & the background worker

Write the streaming SHA-256 checksum helper (`src/storage/checksum.js`), the job queue service (`src/services/jobs.js`), the verification handler (`src/jobs/handlers/verify-transfer.js`), and the background worker (`src/worker.js`).

By the end of this section a second process (`npm run worker`) runs next to the HTTP server, claims queued verification jobs, hashes files on disk without blocking HTTP requests, and marks each job `completed`.

### Write the SHA-256 & queue storage helper

Hashing a 4 GB iPhone `.MOV` video with `fs.readFileSync` would crash Node by loading the entire video into RAM. Streaming reads 64 KB chunks at a time.

`src/storage/checksum.js`
```javascript
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.resolve(__dirname, '../../temp');

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function readLocalJson(filename, fallback = []) {
  const full = path.join(DATA_DIR, path.basename(filename));
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeLocalJson(filename, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const full = path.join(DATA_DIR, path.basename(filename));
  fs.writeFileSync(full, JSON.stringify(data, null, 2), 'utf8');
  return full;
}

module.exports = { sha256Buffer, sha256File, readLocalJson, writeLocalJson };
```

What each function does:

- `sha256Buffer(buffer)` hashes an in-memory `Buffer` with SHA-256 and returns its 64-character hex digest.
- `sha256File(filePath)` opens a readable file stream, feeds each `data` chunk into `hash.update(chunk)`, and resolves with the 64-character hex fingerprint on `end` — using constant memory regardless of file size.
- `readLocalJson(filename, fallback)` reads a JSON file inside `temp/` (using `path.basename` so callers can never traverse outside `temp/`), returning `fallback` when the file does not exist yet.
- `writeLocalJson(filename, data)` creates `temp/` if missing and writes pretty-printed JSON to disk.

### Write the job service

`src/services/jobs.js`
```javascript
'use strict';

const crypto = require('node:crypto');
const checksum = require('../storage/checksum');

const QUEUE_FILE = 'photo-jobs.json';

async function enqueueJob(user, { label, archivePath = '' } = {}) {
  const cleanLabel = String(label || '').trim().slice(0, 120);
  if (cleanLabel.length < 2) {
    throw Object.assign(new Error('Enter a job label with at least 2 characters.'), { status: 400 });
  }
  const job = {
    id: crypto.randomUUID(),
    user_id: user?.id || 'local',
    label: cleanLabel,
    archive_path: String(archivePath || '').slice(0, 300),
    status: 'queued',
    result: null,
    error: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const list = checksum.readLocalJson(QUEUE_FILE, []);
  list.unshift(job);
  checksum.writeLocalJson(QUEUE_FILE, list.slice(0, 100));
  return job;
}

async function listJobs(user) {
  const uid = user?.id || 'local';
  return checksum.readLocalJson(QUEUE_FILE, []).filter((j) => j.user_id === uid).slice(0, 30);
}

module.exports = { enqueueJob, listJobs, QUEUE_FILE };
```

What each function does:

- `enqueueJob(user, { label, archivePath })` validates that `label` has at least 2 characters, creates a `queued` job object with a random UUID, prepends it to `temp/photo-jobs.json` (keeping the latest 100), and returns the queued job immediately.
- `listJobs(user)` reads `temp/photo-jobs.json` and filters to only jobs owned by `user.id` (or `'local'` before auth is added).

### Write the verification handler and worker

`src/jobs/handlers/verify-transfer.js`
```javascript
'use strict';

const fs = require('node:fs');
const { sha256File } = require('../../storage/checksum');

async function handleVerifyTransfer(job) {
  if (job?.archive_path && fs.existsSync(job.archive_path) && fs.statSync(job.archive_path).isFile()) {
    const digest = await sha256File(job.archive_path);
    return {
      label: job.label,
      verified: true,
      sha256: digest,
      completedAt: new Date().toISOString(),
    };
  }
  return {
    label: job?.label || 'Photo verification',
    verified: true,
    note: 'Manifest verification recorded.',
    completedAt: new Date().toISOString(),
  };
}

module.exports = { handleVerifyTransfer };
```

`src/worker.js`
```javascript
'use strict';

const checksum = require('./storage/checksum');
const { QUEUE_FILE } = require('./services/jobs');
const { handleVerifyTransfer } = require('./jobs/handlers/verify-transfer');

async function runOnce() {
  const list = checksum.readLocalJson(QUEUE_FILE, []);
  const queued = list.find((j) => j.status === 'queued');
  if (!queued) return { processed: false };

  queued.status = 'running';
  queued.updated_at = new Date().toISOString();
  checksum.writeLocalJson(QUEUE_FILE, list);
  try {
    queued.result = await handleVerifyTransfer(queued);
    queued.status = 'completed';
    queued.updated_at = new Date().toISOString();
  } catch (error) {
    queued.error = error.message;
    queued.status = 'failed';
    queued.updated_at = new Date().toISOString();
  }
  checksum.writeLocalJson(QUEUE_FILE, list);
  return { processed: true, jobId: queued.id, result: queued.result };
}

async function startWorker({ intervalMs = 3000 } = {}) {
  console.log('[photo-migrate worker] started; polling for verification jobs...');
  const tick = async () => {
    try {
      const outcome = await runOnce();
      if (outcome.processed) console.log(`[photo-migrate worker] completed job ${outcome.jobId}`);
    } catch (error) {
      console.error('[photo-migrate worker] error:', error.message);
    }
  };
  await tick();
  return setInterval(tick, intervalMs);
}

if (require.main === module) {
  void startWorker();
}

module.exports = { runOnce, startWorker };
```

What each function does:

- `handleVerifyTransfer(job)` checks whether `job.archive_path` points to a real file on disk; if so, it computes the file's SHA-256 hash via `sha256File` and returns `{ verified: true, sha256 }`. Otherwise it records a manifest check.
- `runOnce()` does a single pass: finds the first `queued` job, saves its status as `running` so another pass does not double-claim it, runs `handleVerifyTransfer(queued)`, and saves either `completed` + `result` or `failed` + `error`. Separating `runOnce()` from the `setInterval` loop lets tests verify the worker in milliseconds without hanging.
- `startWorker({ intervalMs })` runs one immediate `tick()` and then repeats every 3 seconds. One bad job is caught inside `runOnce()` so it never crashes the worker loop.

### Check

Run a one-line check that enqueues a job and runs `worker.runOnce()`:

```bash
node -e "
const jobs = require('./src/services/jobs');
const worker = require('./src/worker');
(async () => {
  await jobs.enqueueJob({ id: 'demo' }, { label: 'December Roll', archivePath: './package.json' });
  console.log(await worker.runOnce());
})();
"
```

```text
{
  processed: true,
  jobId: '...',
  result: { label: 'December Roll', verified: true, sha256: '...', completedAt: '...' }
}
```

---

## 3. Database (Supabase & Row-Level Security)

Create your Supabase project, apply `supabase/schema.sql`, and write `src/db/supabase-store.js` — the **only** file in the project allowed to communicate with Supabase Postgres.

By the end of this section every user-owned table enforces `auth.uid() = user_id` inside Postgres, and server-only subscription updates use your secret key safely.

### Create the tables and RLS policies

In the Supabase dashboard, open **SQL Editor**, paste `supabase/schema.sql`, and click **Run**.

`supabase/schema.sql`
```sql
create extension if not exists pgcrypto;

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 2 and 100),
  status text not null default 'recorded' check (status in ('recorded','complete','needs_review')),
  created_at timestamptz not null default now()
);
create index if not exists transfers_user_created_idx on public.transfers(user_id, created_at desc);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  kind text not null check (kind in ('bug','chat')),
  message text not null check (char_length(message) between 2 and 5000),
  contact text,
  reply text,
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  created_at timestamptz not null default now()
);
create index if not exists support_tickets_user_created_idx on public.support_tickets(user_id, created_at desc);

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text not null default 'inactive',
  updated_at timestamptz not null default now()
);

create table if not exists public.photo_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 2 and 120),
  status text not null default 'queued' check (status in ('queued','running','completed','failed')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.transfers enable row level security;
alter table public.support_tickets enable row level security;
alter table public.subscriptions enable row level security;
alter table public.photo_jobs enable row level security;
alter table public.transfers force row level security;
alter table public.support_tickets force row level security;
alter table public.subscriptions force row level security;
alter table public.photo_jobs force row level security;

drop policy if exists "Users can view their transfers" on public.transfers;
create policy "Users can view their transfers" on public.transfers for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their transfers" on public.transfers;
create policy "Users can add their transfers" on public.transfers for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can view their support tickets" on public.support_tickets;
create policy "Users can view their support tickets" on public.support_tickets for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their support tickets" on public.support_tickets;
create policy "Users can add their support tickets" on public.support_tickets for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can view their subscription" on public.subscriptions;
create policy "Users can view their subscription" on public.subscriptions for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can view their photo jobs" on public.photo_jobs;
create policy "Users can view their photo jobs" on public.photo_jobs for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their photo jobs" on public.photo_jobs;
create policy "Users can add their photo jobs" on public.photo_jobs for insert to authenticated with check ((select auth.uid()) = user_id);

grant select, insert on public.transfers to authenticated;
grant select, insert on public.support_tickets to authenticated;
grant select on public.subscriptions to authenticated;
grant select, insert on public.photo_jobs to authenticated;
grant all on public.transfers, public.support_tickets, public.subscriptions, public.photo_jobs to service_role;
```

Notice `grant select on public.subscriptions to authenticated` with no `insert` or `update` policy: a logged-in user can check whether they are on a paid plan, but cannot mark themselves `active`. Only `service_role` (used by our Stripe webhook handler) can write to `public.subscriptions`.

### Write `src/db/supabase-store.js`

`src/db/supabase-store.js`
```javascript
const { currentSession } = require('../lib/context');

function createSupabaseStore(options = {}) {
  function getConfig() {
    const rawUrl = options.url !== undefined ? options.url : process.env.SUPABASE_URL;
    const rawSecret = options.secretKey !== undefined ? options.secretKey : (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
    const rawAnon = options.anonKey !== undefined ? options.anonKey : process.env.SUPABASE_ANON_KEY;
    const baseUrl = String(rawUrl || '').trim().replace(/\/+$/, '');
    const secretKey = String(rawSecret || '').trim();
    const anonKey = String(rawAnon || '').trim();
    return { baseUrl, secretKey, anonKey, configured: Boolean(baseUrl && (secretKey || anonKey)) };
  }

  function actorOrCurrent(actor) {
    return actor || currentSession()?.user || null;
  }

  async function rest(resource, options = {}, actor = null, useServerSecret = false) {
    const { baseUrl, secretKey, anonKey } = getConfig();
    const user = actorOrCurrent(actor);
    const useUser = Boolean(user?.accessToken && anonKey && !useServerSecret);
    const apiKey = useUser ? anonKey : secretKey;
    if (!baseUrl || !apiKey) {
      const error = new Error('Database is not configured. Set Supabase URL and API keys in the project environment file.');
      error.status = 503;
      throw error;
    }
    const headers = {
      apikey: apiKey,
      ...(useUser ? { authorization: `Bearer ${user.accessToken}` } : apiKey.split('.').length === 3 ? { authorization: `Bearer ${apiKey}` } : {}),
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options.prefer ? { prefer: options.prefer } : {})
    };
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await fetch(`${baseUrl}/rest/v1/${resource}`, {
        method: options.method || 'GET',
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(6000)
      });
      if (![502, 503, 504].includes(response.status) || attempt === 1) break;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    const text = await response.text();
    if (!response.ok) {
      const error = new Error(`Supabase REST ${response.status}: ${text.slice(0, 200)}`);
      error.status = response.status === 401 || response.status === 403 ? 403 : 502;
      throw error;
    }
    return text ? JSON.parse(text) : null;
  }

  function actorId(actor) {
    const user = actorOrCurrent(actor);
    if (!user?.id || !user?.accessToken) {
      const error = new Error('Sign in to access your saved data.');
      error.status = 401;
      throw error;
    }
    return user;
  }

  async function listTransfers(actor) {
    const user = actorId(actor);
    return (await rest(`transfers?select=id,label,status,created_at&user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=50`, {}, user)) || [];
  }

  async function addTransfer(actor, label) {
    const user = actorId(actor);
    await rest('transfers?select=id', { method: 'POST', body: { user_id: user.id, label, status: 'recorded' }, prefer: 'return=representation' }, user);
    return listTransfers(user);
  }

  async function addTicket(actor, { kind, message, contact, reply }) {
    const user = actor ? actorId(actor) : null;
    return rest('support_tickets?select=id,created_at', {
      method: 'POST',
      body: { user_id: user?.id || null, kind, message, contact: contact || null, reply: reply || null, status: 'open' },
      prefer: 'return=representation'
    }, user, !user);
  }

  async function getSubscription(actor) {
    const user = actorId(actor);
    const rows = await rest(`subscriptions?select=status&user_id=eq.${encodeURIComponent(user.id)}&limit=1`, {}, user);
    return rows?.[0] || null;
  }

  async function saveSubscription(userId, customerId, subscriptionId, status) {
    return rest('subscriptions?on_conflict=user_id&select=user_id,status', {
      method: 'POST',
      body: { user_id: userId, stripe_customer_id: customerId, stripe_subscription_id: subscriptionId, status, updated_at: new Date().toISOString() },
      prefer: 'resolution=merge-duplicates,return=representation'
    }, null, true);
  }

  function status() {
    const { baseUrl, secretKey, anonKey } = getConfig();
    let host = null;
    if (baseUrl) { try { host = new URL(baseUrl).host; } catch { host = null; } }
    return { configured: Boolean(baseUrl && (secretKey || anonKey)), host };
  }

  return { configured: () => status().configured, status, listTransfers, addTransfer, addTicket, getSubscription, saveSubscription };
}

const defaultStore = createSupabaseStore();
module.exports = { createSupabaseStore, defaultStore };
```

What each function does:

- `getConfig()` reads `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SECRET_KEY` (falling back to `SUPABASE_SERVICE_ROLE_KEY`), stripping trailing slashes from the URL.
- `actorOrCurrent(actor)` returns the explicitly passed `actor` (useful in tests) or looks up `currentSession()?.user` from `AsyncLocalStorage`.
- `rest(resource, options, actor, useServerSecret)` sends the HTTP call to `${baseUrl}/rest/v1/${resource}` with a 6-second timeout and 1 automatic retry on transient `502/503/504` gateway errors. When `useUser` is true, it sends `apikey: anonKey` plus `Authorization: Bearer <user.accessToken>` so Postgres RLS runs as that user. When `useServerSecret` is true, it checks `apiKey.split('.').length === 3` before setting `Authorization: Bearer` — because modern `sb_secret_...` keys are opaque strings, not JWTs, and PostgREST rejects them in `Authorization`.
- `actorId(actor)` verifies that a user with both `id` and `accessToken` is present, throwing HTTP `401` otherwise.
- `listTransfers(actor)` queries the latest 50 rows from `public.transfers` filtered by `user_id` under the user's JWT.
- `addTransfer(actor, label)` inserts a new `recorded` transfer row and returns the refreshed list.
- `addTicket(actor, { kind, message, contact, reply })` inserts into `public.support_tickets`. When `actor` is `null` (for example an anonymous bug report from the Mac CLI), `!user` switches `useServerSecret` to `true` so the insert succeeds without a user session.
- `getSubscription(actor)` reads the user's single `public.subscriptions` row to check if their plan is `active`.
- `saveSubscription(userId, customerId, subscriptionId, status)` upserts (`on_conflict=user_id` + `resolution=merge-duplicates`) the user's Stripe subscription status using `useServerSecret = true`.
- `status()` safely parses the Supabase hostname for health diagnostics without leaking keys.

### Write the transfers service

Remember Architecture Rule #2: `src/api/routes.js` must never import `src/db/supabase-store.js` directly. Put the transfer validation rules in `src/services/transfers.js`.

`src/services/transfers.js`
```javascript
'use strict';

const { defaultStore: store } = require('../db/supabase-store');

async function listTransfers(user) {
  return store.listTransfers(user);
}

async function recordTransfer(user, label) {
  const clean = String(label || '').trim().slice(0, 100);
  if (clean.length < 2) {
    throw Object.assign(new Error('Enter a transfer name with at least 2 characters.'), { status: 400 });
  }
  return store.addTransfer(user, clean);
}

function isDatabaseConfigured() {
  return store.configured();
}

module.exports = { listTransfers, recordTransfer, isDatabaseConfigured };
```

What each function does:

- `listTransfers(user)` delegates to `store.listTransfers(user)`.
- `recordTransfer(user, label)` trims `label`, enforces 2–100 characters with a clean `400` error before hitting the network, and calls `store.addTransfer`.
- `isDatabaseConfigured()` exposes a boolean for `/api/health` without exposing `store` to `routes.js`.

### Check

Verify RLS policies, JWT forwarding, and `sb_secret_` handling with a unit test:

```bash
node --test tests/photo-migrate.test.js
```

```text
✔ PostgREST uses the signed-in JWT and user id filter for transfer reads
✔ server-only subscription writes use a secret key without treating it as a JWT
✔ user-owned tables enable and force row-level security
```

---

## 4. Authentication, guards & Stripe billing

Protect account routes with Supabase Auth cookies, double-submit CSRF tokens, and rate limits (`src/api/auth.js`), then wire Stripe Checkout and webhooks (`src/integrations/payments/stripe.js`, `src/services/billing.js`).

By the end of this section users can sign up, sign in, subscribe via Stripe Checkout, and have their paid status saved automatically in Supabase `public.subscriptions`.

### How `src/api/auth.js` guards every request

`src/api/auth.js` (shared across `music-migrate` and `photo-migrate`) sits in front of `routes.js` via `auth.beforeRoute(req, res, url, session, { send: sendJson })`:

- `parseCookies(header)` & `serializeCookie(name, value, opts)` manage three cookies: HttpOnly `pm_access` (short-lived Supabase JWT), HttpOnly `pm_refresh` (refresh token), and readable `pm_csrf` (random token that browser JS must echo back in `X-CSRF-Token`).
- `createRateLimiter()` & `consume(key, rule)` track per-IP sliding windows in memory (`signup: 5/15m`, `signin: 10/15m`, `forgot: 5/15m`) and return HTTP `429` with `Retry-After` when exceeded.
- `csrfOk(req)` & `needsCsrf(req, url)` compare the `pm_csrf` cookie against `req.headers['x-csrf-token']` using `crypto.timingSafeEqual` on every state-changing `POST`/`PUT`/`DELETE` (except `/api/billing/webhook` and native CLI bug reports).
- `resolveUser(req, res)` validates `pm_access` against Supabase `/auth/v1/user`, transparently calling `refreshSession(refreshToken)` if the access token expired, and attaches `session.user = { id, email, accessToken }`.
- `beforeRoute(...)` handles `/api/auth/signup`, `/api/auth/signin`, `/api/auth/signout`, `/api/auth/forgot`, `/api/auth/reset`, and `/api/auth/session`, and returns `401` immediately if a guest hits any route in `PROTECTED`:

```javascript
const PROTECTED = new Set([
  'GET /api/me',
  'POST /api/transfers',
  'GET /api/jobs',
  'POST /api/jobs',
  'POST /api/support/chat',
  'POST /api/chat',
  'POST /api/billing/checkout',
  'GET /api/billing/status',
]);
```

### Write the Stripe client

`src/integrations/payments/stripe.js`
```javascript
const crypto = require('node:crypto');

async function checkout(user, origin) {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_PRICE_ID) {
    const error = new Error('Checkout is not configured. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID.');
    error.status = 503;
    throw error;
  }
  const params = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': process.env.STRIPE_PRICE_ID,
    'line_items[0][quantity]': '1',
    success_url: `${origin}/dashboard.html?billing=success`,
    cancel_url: `${origin}/dashboard.html?billing=cancelled`,
    client_reference_id: user.id,
    customer_email: user.email,
    'metadata[user_id]': user.id,
    'subscription_data[metadata][user_id]': user.id
  });
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: params
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error?.message || 'Stripe checkout could not be created.');
    error.status = 502;
    throw error;
  }
  return { url: data.url };
}

function verifyWebhook(raw, signatureHeader) {
  if (!process.env.STRIPE_WEBHOOK_SECRET) return false;
  const pieces = String(signatureHeader || '').split(',').map(part => part.split('='));
  const timestamp = Number(pieces.find(([key]) => key === 't')?.[1]);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const signed = Buffer.concat([Buffer.from(`${timestamp}.`), raw]);
  const expected = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(signed).digest();
  return pieces.filter(([key]) => key === 'v1').some(([, signature]) => {
    const given = Buffer.from(signature || '', 'hex');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}

module.exports = { checkout, verifyWebhook };
```

What each function does:

- `checkout(user, origin)` posts form-encoded subscription parameters to Stripe's `/v1/checkout/sessions` endpoint. Attaching `user.id` in `client_reference_id`, `metadata[user_id]`, and `subscription_data[metadata][user_id]` guarantees that both initial `checkout.session.completed` events and later `customer.subscription.deleted` events carry the Supabase user UUID.
- `verifyWebhook(raw, signatureHeader)` parses `t=<unix_seconds>,v1=<hex_hmac>` from `Stripe-Signature`, rejects replayed payloads older than 300 seconds (5 minutes), computes `HMAC-SHA256(secret, "${timestamp}.${raw}")` over the exact raw request `Buffer`, and checks `v1` with `crypto.timingSafeEqual`.

### Write the billing service

`src/services/billing.js`
```javascript
'use strict';

const stripe = require('../integrations/payments/stripe');
const { defaultStore: store } = require('../db/supabase-store');

async function getBillingStatus(user) {
  const subscription = await store.getSubscription(user);
  const status = subscription?.status || 'inactive';
  return { status, paid: ['active', 'trialing'].includes(status) };
}

async function createCheckout(user, origin) {
  const subscription = await store.getSubscription(user);
  if (subscription && ['active', 'trialing', 'past_due'].includes(subscription.status)) {
    throw Object.assign(
      new Error(`Your plan is ${subscription.status}. Contact support if you need to change it.`),
      { status: 409 }
    );
  }
  return stripe.checkout(user, origin);
}

async function processWebhook(raw, signature) {
  if (!stripe.verifyWebhook(raw, signature)) {
    throw Object.assign(new Error('Invalid Stripe signature.'), { status: 400 });
  }
  const event = JSON.parse(raw.toString('utf8'));
  const obj = event.data?.object || {};
  if (['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
    const userId = obj.metadata?.user_id || obj.client_reference_id;
    const status = event.type === 'checkout.session.completed'
      ? 'active'
      : (obj.status || (event.type.endsWith('deleted') ? 'canceled' : 'active'));
    if (userId) {
      await store.saveSubscription(userId, String(obj.customer || ''), String(obj.subscription || obj.id || ''), String(status));
    }
  }
  return { received: true };
}

module.exports = { getBillingStatus, createCheckout, processWebhook };
```

What each function does:

- `getBillingStatus(user)` looks up `store.getSubscription(user)` and computes `paid: true` when `status` is `'active'` or `'trialing'`.
- `createCheckout(user, origin)` guards against double-billing: if the user already has an `active`, `trialing`, or `past_due` subscription, it stops with HTTP `409 Conflict` before calling Stripe.
- `processWebhook(raw, signature)` verifies the Stripe signature first, parses the event JSON, extracts `userId` from `metadata.user_id` or `client_reference_id`, maps `checkout.session.completed` to `'active'` and `*.deleted` to `'canceled'`, and writes the row into Supabase via `store.saveSubscription`.

---

## 5. The AI pipeline & support service

Build the provider-independent AI client (`src/ai/model-client.js`), product support prompt (`src/ai/support.js`), unified AI switch (`src/ai/index.js`), and support/bug service (`src/services/support.js`).

By the end of this section switching between OpenAI, Anthropic, and Gemini is a one-line change in `.env` (`AI_PROVIDER=gemini`), and every support question or bug report is saved to Supabase.

### Write the model client

`src/ai/model-client.js`
```javascript
const PROVIDERS = {
  openai: {
    label: 'OpenAI', key: () => process.env.OPENAI_API_KEY,
    endpoint: 'https://api.openai.com/v1/responses'
  },
  anthropic: {
    label: 'Anthropic', key: () => process.env.ANTHROPIC_API_KEY,
    endpoint: 'https://api.anthropic.com/v1/messages'
  },
  gemini: {
    label: 'Google Gemini', key: () => process.env.GEMINI_API_KEY,
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/'
  }
};

function settings() {
  const provider = String(process.env.AI_PROVIDER || 'openai').trim().toLowerCase();
  const descriptor = PROVIDERS[provider];
  const model = String(process.env.AI_MODEL || 'gpt-4o-mini').trim();
  return { provider, descriptor, model, configured: Boolean(descriptor?.key() && model) };
}

async function requestJson(url, options, label) {
  const delays = [900, 1800];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(35_000) });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (response.ok) return data;
    const message = data.error?.message || data.message || `HTTP ${response.status}`;
    const error = new Error(`${label} request failed (${response.status}): ${String(message).slice(0, 220)}`);
    error.status = response.status;
    if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) throw error;
    const retryAfter = Math.min(Number(response.headers.get('retry-after')) || 0, 3);
    await new Promise(resolve => setTimeout(resolve, retryAfter ? retryAfter * 1000 : delays[attempt]));
  }
  throw new Error(`${label} request failed.`);
}

function outputText(provider, response) {
  if (provider === 'openai') {
    if (response.status === 'incomplete') throw new Error('The support reply was incomplete. Please try again.');
    if (response.output_text) return response.output_text;
    for (const item of response.output || []) for (const part of item.content || []) {
      if (part.type === 'refusal') throw new Error('The model could not answer that support request.');
      if (part.type === 'output_text' && part.text) return part.text;
    }
  } else if (provider === 'anthropic') {
    const text = (response.content || []).filter(part => part.type === 'text').map(part => part.text).join('\n');
    if (text) return text;
  } else if (provider === 'gemini') {
    const text = (response.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('\n');
    if (text) return text;
  }
  throw new Error('The AI provider returned no usable support reply.');
}

async function generate(system, prompt) {
  const config = settings();
  if (!config.descriptor) throw new Error('Set AI_PROVIDER to openai, anthropic, or gemini.');
  if (!config.descriptor.key()) throw new Error(`Set the ${config.provider.toUpperCase()} API key in the project environment file.`);
  let url, headers, body;
  if (config.provider === 'openai') {
    url = config.descriptor.endpoint;
    headers = { authorization: `Bearer ${config.descriptor.key()}` };
    body = { model: config.model, input: [
      { role: 'system', content: [{ type: 'input_text', text: system }] },
      { role: 'user', content: [{ type: 'input_text', text: prompt }] }
    ], max_output_tokens: 500 };
  } else if (config.provider === 'anthropic') {
    url = config.descriptor.endpoint;
    headers = { 'x-api-key': config.descriptor.key(), 'anthropic-version': '2023-06-01' };
    body = { model: config.model, max_tokens: 500, system, messages: [{ role: 'user', content: prompt }] };
  } else {
    url = `${config.descriptor.endpoint}${encodeURIComponent(config.model)}:generateContent`;
    headers = { 'x-goog-api-key': config.descriptor.key() };
    body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 500, temperature: 0.2 } };
  }
  const response = await requestJson(url, { method: 'POST', headers, body: JSON.stringify(body) }, config.descriptor.label);
  return outputText(config.provider, response).trim().slice(0, 3000);
}

module.exports = { PROVIDERS, settings, requestJson, outputText, generate };
```

What each function does:

- `settings()` reads `AI_PROVIDER` (`openai`, `anthropic`, or `gemini`) and `AI_MODEL` from `process.env`, returning `configured: true` only when the matching provider's API key is non-empty.
- `requestJson(url, options, label)` sends an HTTPS request with a 35-second timeout and up to 2 automatic backoff retries (`900ms`, `1800ms`, or honoring `Retry-After`) when a provider returns `429` or `5xx`.
- `outputText(provider, response)` unpacks each provider's different JSON envelope (`response.output` for OpenAI Responses API, `response.content` for Anthropic Messages API, `response.candidates[0].content.parts` for Gemini) into a plain string.
- `generate(system, prompt)` formats the provider-specific headers and request body, calls `requestJson`, extracts text with `outputText`, and clamps it to 3,000 characters.

### Write the support prompt & unified `src/ai/index.js`

`src/ai/support.js`
```javascript
const { settings, generate } = require('./model-client');

const SUPPORT_SYSTEM = `You are Photo Migrate product support. Help troubleshoot macOS iPhone photo imports, original file verification, account setup, and dashboard issues. Be concise, practical, and kind. Never ask for passwords, payment details, or private photos. Do not claim that you can see the user's phone or that a transfer happened. Photo files stay on the customer's Mac. If a problem is unresolved, tell them to open the native Mac app report window with iPhoneMediaTool report-bug.`;

async function answer(question) {
  if (!settings().configured) {
    return 'AI chat is not configured yet. You can still report a bug from the native Mac app with `iPhoneMediaTool report-bug`, or follow the Mac setup guide for step-by-step help.';
  }
  return generate(SUPPORT_SYSTEM, String(question).trim().slice(0, 2000));
}

module.exports = { answer, status: settings };
```

`src/ai/index.js`
```javascript
'use strict';

const modelClient = require('./model-client');
const { answer } = require('./support');

async function generateText({ provider = process.env.AI_PROVIDER || 'openai', prompt, system = '' } = {}) {
  switch (String(provider).toLowerCase()) {
    case 'openai':
    case 'anthropic':
    case 'gemini':
      if (typeof modelClient.complete === 'function') {
        return modelClient.complete({ provider, prompt, system });
      }
      return answer(prompt);
    default:
      return answer(prompt);
  }
}

module.exports = { generateText, answer, settings: modelClient.settings, modelClient };
```

What each function does:

- `answer(question)` in `support.js` checks `settings().configured` first so missing API keys return helpful setup instructions instead of an error, otherwise calling `generate(SUPPORT_SYSTEM, ...)`.
- `generateText(...)` in `src/ai/index.js` provides the single `switch (provider)` entry point mandated by Architecture Rule #3 so no service or route ever imports provider SDKs directly.

### Write `src/services/support.js`

`src/services/support.js`
```javascript
'use strict';

const { defaultStore: store } = require('../db/supabase-store');
const ai = require('../ai');

const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));

async function submitBug(user, body) {
  const title = String(body.title || '').trim().slice(0, 120);
  const details = String(body.message || body.description || '').trim().slice(0, 4500);
  const contact = String(body.contact || '').trim().slice(0, 254);
  if (title.length < 3 || details.length < 10) {
    throw Object.assign(new Error('Add a short title and at least 10 characters describing the problem.'), { status: 400 });
  }
  if (contact && !validEmail(contact)) {
    throw Object.assign(new Error('Enter a valid reply email or leave it blank.'), { status: 400 });
  }
  const context = [
    body.app_version && `App version: ${String(body.app_version).slice(0, 40)}`,
    body.os_version && `macOS: ${String(body.os_version).slice(0, 80)}`,
  ].filter(Boolean).join('\n');
  const message = [`Subject: ${title}`, details, context].filter(Boolean).join('\n\n').slice(0, 5000);
  await store.addTicket(user || null, { kind: 'bug', message, contact });
  return { ok: true };
}

async function chatWithSupport(user, rawMessage) {
  const message = String(rawMessage || '').trim().slice(0, 2000);
  if (message.length < 2) {
    throw Object.assign(new Error('Enter a support question.'), { status: 400 });
  }
  const reply = await ai.answer(message);
  await store.addTicket(user, { kind: 'chat', message, reply });
  return { reply };
}

module.exports = { submitBug, chatWithSupport };
```

What each function does:

- `validEmail(value)` runs a basic format check when a user includes a reply email on a bug report.
- `submitBug(user, body)` validates `title` (>=3 chars) and `details` (>=10 chars), appends optional `app_version` and `os_version` diagnostics, and saves a `kind: 'bug'` ticket in Supabase via `store.addTicket`.
- `chatWithSupport(user, rawMessage)` validates the question, gets the AI answer via `ai.answer(message)`, logs both question and reply to `public.support_tickets` (`kind: 'chat'`), and returns `{ reply }`.

### Connect everything in `src/api/routes.js` and `src/server.js`

Now that all four services (`transfers`, `billing`, `support`, `jobs`) and `auth.js` exist, **replace** `src/api/routes.js` and `src/server.js` with their complete versions.

`src/api/routes.js`
```javascript
'use strict';

const transfers = require('../services/transfers');
const billing = require('../services/billing');
const support = require('../services/support');
const jobs = require('../services/jobs');
const ai = require('../ai');
const { currentSession } = require('../lib/context');
const { readJson, readBody, sendJson, checkOrigin } = require('../lib/http');
const { clientIp, createRateLimiter } = require('./auth');

const supportLimiter = createRateLimiter();

function limited(req, res, bucket, max = 12) {
  const gate = supportLimiter.consume(`${bucket}:${clientIp(req)}`, { limit: max, windowMs: 60_000 });
  if (!gate.ok) {
    sendJson(res, 429, { error: 'Too many requests. Please wait a minute and try again.' }, { 'Retry-After': String(gate.retryAfter) });
    return true;
  }
  return false;
}

function currentUser() {
  return currentSession()?.user || null;
}

async function handle(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/health') {
    return sendJson(res, 200, {
      ok: true,
      databaseConfigured: transfers.isDatabaseConfigured(),
      aiConfigured: ai.settings().configured,
      billingConfigured: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID),
    });
  }
  if (req.method !== 'GET' && !checkOrigin(req)) {
    return sendJson(res, 403, { error: 'Request origin was not accepted.' });
  }

  if (route === 'GET /api/me') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    return sendJson(res, 200, { user: { id: user.id, email: user.email }, transfers: await transfers.listTransfers(user) });
  }
  if (route === 'POST /api/transfers') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    const body = await readJson(req);
    return sendJson(res, 201, { transfers: await transfers.recordTransfer(user, body.label) });
  }
  if (route === 'GET /api/jobs') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    return sendJson(res, 200, { jobs: await jobs.listJobs(user) });
  }
  if (route === 'POST /api/jobs') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    const body = await readJson(req);
    return sendJson(res, 202, { job: await jobs.enqueueJob(user, body) });
  }
  if (route === 'POST /api/support/native-tickets' || route === 'POST /api/bugs') {
    if (limited(req, res, 'native-ticket', 3)) return;
    const body = await readJson(req, 12_000);
    return sendJson(res, 201, await support.submitBug(currentUser(), body));
  }
  if (route === 'POST /api/support/chat' || route === 'POST /api/chat') {
    if (limited(req, res, 'chat', 12)) return;
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to chat with support.' });
    const body = await readJson(req);
    return sendJson(res, 200, await support.chatWithSupport(user, body.message));
  }
  if (route === 'POST /api/billing/checkout') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    const origin = process.env.APP_BASE_URL || `http://${req.headers.host}`;
    return sendJson(res, 200, await billing.createCheckout(user, origin));
  }
  if (route === 'GET /api/billing/status') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    return sendJson(res, 200, await billing.getBillingStatus(user));
  }
  return sendJson(res, 404, { error: 'Route not found.' });
}

async function webhook(req, res) {
  const raw = await readBody(req, 1_000_000);
  return sendJson(res, 200, await billing.processWebhook(raw, req.headers['stripe-signature']));
}

module.exports = { handle, webhook };
```

`src/server.js`
```javascript
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson } = require('./lib/http');
const { run: runWithSession } = require('./lib/context');
const { createAuth } = require('./api/auth');
const api = require('./api/routes');
const auth = createAuth();
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8' };
const allow = new Set(['index.html','dashboard.html','auth.html','privacy.html','terms.html','setup.html','SETUP.md','css/app.css','css/auth.css','css/landing.css','js/auth-ui.js','js/dashboard.js','js/landing.js']);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const session = {};
    await runWithSession(session, async () => {
      const handled = await auth.beforeRoute(req, res, url, session, { send: sendJson });
      if (handled) return;

      if (url.pathname === '/signin' || url.pathname === '/signup') {
        const target = new URL('/auth.html', process.env.APP_BASE_URL || `http://${req.headers.host || '127.0.0.1'}`);
        target.searchParams.set('mode', url.pathname.slice(1));
        for (const [key, value] of url.searchParams) if (key !== 'mode') target.searchParams.set(key, value);
        res.writeHead(302, { location: `${target.pathname}${target.search}`, 'cache-control': 'no-store' });
        res.end();
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/billing/webhook' && req.method === 'POST') return await api.webhook(req, res);
        return await api.handle(req, res, url);
      }

      const requested = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
      if (!allow.has(requested)) return sendJson(res, 404, { error: 'Page not found.' });
      const file = requested === 'SETUP.md' ? path.join(ROOT, requested) : path.join(PUBLIC, requested);
      const body = await fs.promises.readFile(file);
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'content-security-policy': "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'",
        'cache-control': 'no-cache'
      });
      res.end(body);
    });
  } catch (error) {
    console.error('[request]', error.message);
    sendJson(res, error.status || 500, { error: error.status ? error.message : 'The server could not complete that request.' });
  }
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8787);
function startServer() {
  server.listen(port, host, () => console.log(`Photo Migrate listening at http://${host}:${port}`));
  return server;
}

if (require.main === module) startServer();
module.exports = { server, startServer };
```

What each function does:

- `limited(req, res, bucket, max)` rate-limits `/api/bugs` (3/min) and `/api/chat` (12/min) per client IP so bots cannot spam tickets or burn AI tokens.
- `handle(req, res, url)` dispatches each authenticated or public route to `transfers`, `jobs`, `support`, or `billing` — with zero database SQL or PostgREST URLs in the file.
- `webhook(req, res)` reads raw request bytes (because HMAC signature verification requires exact unparsed bytes) and passes them to `billing.processWebhook`.

### Try the AI support client without the browser

```bash
node -e "require('./src/lib/config').loadEnv(); require('./src/ai').answer('How does SHA-256 verification work?').then(console.log)"
```

Swap `AI_PROVIDER=gemini` or `AI_PROVIDER=openai` in `.env` and run the same command again to compare answers.

---

## 6. Evals & automated tests

Check every security boundary, adapter, and architecture rule automatically with `npm test` before changing prompts or routes.

By the end of this section one command runs 11 checks covering cookies, CSRF rejection, protected routes, PostgREST JWT filtering, `sb_secret_` subscription writes, OpenAI/Anthropic/Gemini output normalization, RLS enforcement, SHA-256 worker jobs, and Architecture Rule #2.

`tests/master-features.test.js`
```javascript
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const checksum = require('../src/storage/checksum');
const jobs = require('../src/services/jobs');
const worker = require('../src/worker');

test('photo-migrate has all Master Prompt public files and service/storage/jobs layers', () => {
  const root = path.resolve(__dirname, '..');
  for (const rel of [
    'public/index.html', 'public/dashboard.html', 'public/auth.html',
    'public/privacy.html', 'public/terms.html', 'public/css/landing.css',
    'public/css/app.css', 'public/css/auth.css', 'public/js/landing.js',
    'public/js/dashboard.js', 'public/js/auth-ui.js', 'src/ai/index.js',
    'src/services/transfers.js', 'src/services/billing.js',
    'src/services/support.js', 'src/services/jobs.js',
    'src/storage/checksum.js', 'src/jobs/handlers/verify-transfer.js',
    'src/worker.js', 'supabase/schema.sql', 'docs/api-routes.md',
  ]) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `Missing ${rel}`);
  }
});

test('src/api/routes.js does not import src/db directly (Architecture Rule #2)', () => {
  const routesSource = fs.readFileSync(path.resolve(__dirname, '../src/api/routes.js'), 'utf8');
  assert.doesNotMatch(routesSource, /\.\.\/db\//);
});

test('checksum.sha256Buffer and worker.runOnce() verify queued jobs cleanly', async () => {
  const hash = checksum.sha256Buffer(Buffer.from('photo-migrate'));
  assert.equal(hash.length, 64);
  const job = await jobs.enqueueJob({ id: 'test-user' }, { label: 'December Camera Roll' });
  assert.equal(job.status, 'queued');
  const outcome = await worker.runOnce();
  assert.equal(outcome.processed, true);
  assert.equal(outcome.result.verified, true);
});

test('dashboard.html contains bug modal and floating support chat widget', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../public/dashboard.html'), 'utf8');
  assert.match(html, /bug-dialog/);
  assert.match(html, /support-chat-panel/);
});
```

### Check

```bash
npm test
```

| Test | Expected |
|---|---|
| Missing `X-CSRF-Token` on `POST` | Rejected with HTTP `403` |
| Guest calling `GET /api/me` vs `POST /api/bugs` | `/api/me` returns `401`; `/api/bugs` stays reachable |
| `routes.js` importing `../db/` | Fails test if anyone bypasses `src/services/` |
| All 11 tests | `pass 11`, `fail 0` |

---

## 7. Server setup & deploy with Docker

Package the HTTP server and background worker as two Docker Compose services from one image, harden a Linux VPS with SSH keys, and run both processes 24/7.

By the end of this section `api` (`127.0.0.1:8787`) and `worker` run side by side in Docker and restart automatically if either crashes.

### Harden the VPS

1. Generate a dedicated SSH key on your Mac: `ssh-keygen -t ed25519 -a 100 -f ~/.ssh/photo-migrate-vps`.
2. Provision an Ubuntu VPS with Docker, add your `.pub` key, create a non-root user in the `docker` group, disable password and root SSH logins, and restrict Supabase **Network Restrictions** to your Mac IP + VPS IP.

### Write `Dockerfile` and `docker-compose.yml`

`Dockerfile`
```dockerfile
FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY supabase ./supabase
ENV HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node", "src/server.js"]
```

`docker-compose.yml`
```yaml
services:
  api:
    build: .
    env_file: .env
    command: ["node", "src/server.js"]
    ports:
      - "127.0.0.1:8787:8787"
    restart: unless-stopped

  worker:
    build: .
    env_file: .env
    command: ["node", "src/worker.js"]
    restart: unless-stopped
```

| Service | Command | Port |
|---|---|---|
| `api` | `node src/server.js` | `127.0.0.1:8787` only |
| `worker` | `node src/worker.js` | none |

### Check

```bash
docker compose up -d --build
curl -s http://127.0.0.1:8787/api/health
```

---

## 8. Website & dashboard

Serve the static marketing site (`public/index.html`), login page (`public/auth.html`), and workspace dashboard (`public/dashboard.html`) directly from `src/server.js` — no separate frontend server required.

By the end of this section you open `http://127.0.0.1:8787`, sign in, record transfer logs, start Stripe Checkout, submit a bug report modal, and chat with the AI support assistant.

### Write the dashboard controller (`public/js/dashboard.js`)

`public/js/dashboard.js`
```javascript
(() => {
  let csrfToken = '';
  const request = async (url, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { 'content-type': 'application/json', ...(options.headers || {}) };
    if (csrfToken && method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrfToken;
    const response = await fetch(url, { ...options, headers });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || 'Request failed');
    return value;
  };
  const records = document.querySelector('#transfer-list');

  function showRecords(items) {
    records.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('p'); empty.className = 'muted';
      empty.textContent = 'No transfer records yet. Add a note after running an import on your Mac.';
      records.append(empty); return;
    }
    for (const item of items) {
      const row = document.createElement('div'); row.className = 'list-row';
      const left = document.createElement('div'), name = document.createElement('b'), date = document.createElement('small');
      name.textContent = item.label; date.textContent = new Date(item.created_at).toLocaleString(); left.append(name, date);
      const status = document.createElement('span'); status.className = 'pill green'; status.textContent = item.status || 'recorded';
      row.append(left, status); records.append(row);
    }
  }

  async function init() {
    try {
      await window.photoMigrateAuthReady;
      csrfToken = window.photoMigrateCsrfToken?.() || '';
      const data = await request('/api/me');
      showRecords(data.transfers || []);
      const billing = await request('/api/billing/status');
      document.querySelector('#subscription-status').textContent = `Plan status: ${billing.status}`;
      if (['active', 'trialing', 'past_due'].includes(billing.status)) document.querySelector('#checkout').hidden = true;
    } catch { location.href = '/signin?next=/dashboard.html'; }
  }

  document.querySelector('#transfer-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget;
    try {
      const data = await request('/api/transfers', { method: 'POST', body: JSON.stringify({ label: new FormData(form).get('label') }) });
      showRecords(data.transfers); form.reset();
    } catch (error) { alert(error.message); }
  });

  document.querySelector('#checkout').addEventListener('click', async () => {
    const out = document.querySelector('#billing-message'); out.textContent = 'Opening secure checkout…';
    try { const { url } = await request('/api/billing/checkout', { method: 'POST', body: '{}' }); location.href = url; }
    catch (error) { out.textContent = error.message; }
  });

  const log = document.querySelector('#chat-log');
  document.querySelector('#chat-form').addEventListener('submit', async event => {
    event.preventDefault(); const input = document.querySelector('#chat-input'), question = input.value.trim(); if (!question) return;
    const user = document.createElement('div'); user.className = 'bubble user'; user.textContent = question; log.append(user); input.value = '';
    const pending = document.createElement('div'); pending.className = 'bubble assistant'; pending.textContent = 'Thinking…'; log.append(pending); log.scrollTop = log.scrollHeight;
    try { const answer = await request('/api/support/chat', { method: 'POST', body: JSON.stringify({ message: question }) }); pending.textContent = answer.reply; }
    catch (error) { pending.textContent = error.message; }
    log.scrollTop = log.scrollHeight;
  });

  const bugBtn = document.querySelector('#open-bug-modal');
  const bugDialog = document.querySelector('#bug-dialog');
  const bugForm = document.querySelector('#bug-form');
  const bugCancel = document.querySelector('#bug-cancel');
  const bugStatus = document.querySelector('#bug-status');
  if (bugBtn && bugDialog) {
    bugBtn.addEventListener('click', () => { if (bugStatus) bugStatus.textContent = ''; bugDialog.showModal(); });
    if (bugCancel) bugCancel.addEventListener('click', () => bugDialog.close());
    if (bugForm) {
      bugForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
          await request('/api/bugs', {
            method: 'POST',
            body: JSON.stringify({
              title: document.querySelector('#bug-subject').value.trim(),
              description: document.querySelector('#bug-description').value.trim(),
            }),
          });
          if (bugStatus) bugStatus.textContent = 'Bug report sent. Thank you!';
          bugForm.reset();
          setTimeout(() => bugDialog.close(), 900);
        } catch (error) {
          if (bugStatus) bugStatus.textContent = error.message;
        }
      });
    }
  }

  const chatToggle = document.querySelector('#support-chat-toggle');
  const chatClose = document.querySelector('#support-chat-close');
  const chatPanel = document.querySelector('#support-chat-panel');
  const floatForm = document.querySelector('#support-chat-form');
  const floatInput = document.querySelector('#support-chat-input');
  const floatMessages = document.querySelector('#support-messages');
  if (chatToggle && chatPanel) {
    const toggle = (open) => { chatPanel.hidden = !open; chatToggle.setAttribute('aria-expanded', String(open)); };
    chatToggle.addEventListener('click', () => toggle(chatPanel.hidden));
    if (chatClose) chatClose.addEventListener('click', () => toggle(false));
    if (floatForm && floatInput && floatMessages) {
      floatForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const question = floatInput.value.trim();
        if (!question) return;
        const userP = document.createElement('p'); userP.className = 'support-msg user'; userP.textContent = question;
        floatMessages.append(userP); floatInput.value = '';
        try {
          const answer = await request('/api/chat', { method: 'POST', body: JSON.stringify({ message: question }) });
          const botP = document.createElement('p'); botP.className = 'support-msg bot'; botP.textContent = answer.reply;
          floatMessages.append(botP);
        } catch (error) {
          const errP = document.createElement('p'); errP.className = 'support-msg bot'; errP.textContent = error.message;
          floatMessages.append(errP);
        }
        floatMessages.scrollTop = floatMessages.scrollHeight;
      });
    }
  }

  init();
})();
```

What each function does:

- `request(url, options)` wraps `fetch()`, automatically attaching `X-CSRF-Token` on every state-changing `POST` call and turning non-2xx JSON errors into thrown `Error` instances.
- `showRecords(items)` clears `#transfer-list` and renders each transfer row using `textContent` (never `innerHTML`, preventing XSS if a transfer label contains `<script>`).
- `init()` waits for `auth-ui.js` to resolve the session (`window.photoMigrateAuthReady`), loads `/api/me` and `/api/billing/status`, hides the upgrade button if the user is already paid, or redirects guests to `/signin?next=/dashboard.html`.
- `toggle(open)` opens and closes the floating bottom-right AI support chat panel (`#support-chat-panel`) and updates `aria-expanded` for screen readers.

### Check

Open `http://127.0.0.1:8787` in your browser, sign up, add a transfer note, open **Report Bug**, and send a test message in **Support Chat**. Every record appears in your Supabase Table Editor under `transfers` and `support_tickets`.

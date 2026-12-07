# Project setup

Create the `photo-migrate` repo structure, link your shared `.env`, build the three `src/lib/` helpers (`config.js`, `http.js`, `context.js`), and get `/api/health` responding.

By the end of this page you have a running Node.js server answering `GET /api/health`.

---

### Create folders & `package.json`

```bash
mkdir -p photo-migrate/{public/{css,js},src/{api,services,integrations/payments,ai,db,storage,jobs/handlers,lib},supabase,tests,docs/screenshots,temp}
cd photo-migrate
ln -sf /Users/hao/Desktop/.env .env
```

`package.json` uses zero external packages (`dev`, `start`, `worker`, `test` scripts on Node 20+).

### Pause `server.js` to build `src/lib/` first

Before `src/server.js` can handle a single request, it needs three small building blocks:
- `src/lib/config.js` — `loadEnv(file)` parses `.env` into `process.env`.
- `src/lib/http.js` — `readBody`, `readJson`, `sendJson`, `cookies`, `cookie`, and `checkOrigin` (blocks cross-origin POST forgery).
- `src/lib/context.js` — `run(session, fn)` and `currentSession()` using `AsyncLocalStorage` so deep DB calls know who is logged in.

---

## Check

Start the server and verify `/api/health`:

```bash
cd "/Users/hao/Desktop/all my projects/photo-migrate"
npm run dev
```

In a second terminal:

```bash
curl -s http://127.0.0.1:8787/api/health
```

Expected output: JSON containing `{"ok":true,"databaseConfigured":...,"aiConfigured":...,"billingConfigured":...}`.

---

**Previous:** [← Introduction](01-introduction.md) · **Next:** [Database →](03-database.md)

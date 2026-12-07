# Website, dashboard & tests

Finish the marketing landing page, authentication flow, and dashboard UI (with Stripe checkout, Bug Report modal, and Floating AI Support Chat), then run the full test suite.

By the end of this page all 11 tests pass and your Photo Migrate site matches `music-migrate`'s exact look and feel.

---

### Pages & Scripts (`public/`)

- `public/index.html` + `public/js/landing.js` — Hero preview, 3-step transfer flow, privacy callout, Free Mac Toolkit vs. Pro Subscription pricing, and footer links.
- `public/auth.html` + `public/js/auth-ui.js` — Supabase Auth signup/signin and CSRF token helper (`window.photoMigrateCsrfToken()`).
- `public/dashboard.html` + `public/js/dashboard.js` — Displays transfer records (`/api/me`), Stripe membership status (`/api/billing/status`) & checkout button (`/api/billing/checkout`), **Report Bug** modal (`<dialog id="bug-dialog">` → `/api/bugs`), and **Floating Support Chat** (`#support-chat-panel` → `/api/chat`).
- `public/setup.html`, `public/privacy.html`, `public/terms.html` — Setup guide and legal pages.

---

## Check

Run the complete test suite:

```bash
cd "/Users/hao/Desktop/all my projects/photo-migrate"
npm test
```

Expected result: **11/11 tests passing**.

Start both processes locally and visit `http://127.0.0.1:8787`:

```bash
npm run dev      # Terminal 1
npm run worker   # Terminal 2
```

---

**Previous:** [← SHA-256 worker & AI support](05-worker-and-ai.md) · **Back to:** [Course Index](README.md)

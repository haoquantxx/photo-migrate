# Auth, billing & services

Protect routes with Supabase Auth + CSRF cookies (`src/api/auth.js`), add Stripe Checkout + Webhooks (`src/integrations/payments/stripe.js`), and enforce Architecture Rule #2 with `src/services/*`.

By the end of this page `src/api/routes.js` is completely thin — zero direct database imports — and handles paid subscriptions end to end.

---

### Step 1: Auth & CSRF (`src/api/auth.js`)

`auth.beforeRoute(...)` runs before every route in `src/server.js`. It checks HttpOnly cookies, enforces `X-CSRF-Token` on state-changing `POST` requests, and protects `GET /api/me`, `POST /api/transfers`, `GET/POST /api/jobs`, `POST /api/chat`, `POST /api/billing/checkout`, and `GET /api/billing/status` — while keeping `POST /api/bugs` (native Mac bug reports) and `POST /api/billing/webhook` reachable.

### Step 2: Stripe (`src/integrations/payments/stripe.js`)

- `checkout(user, origin)` creates a Stripe subscription Checkout session tagged with `client_reference_id = user.id`.
- `verifyWebhook(raw, signatureHeader)` verifies Stripe's HMAC-SHA256 `stripe-signature` header.

### Step 3: Build `src/services/*` before finishing `src/api/routes.js`

Why? **Architecture Rule #2**: `routes.js` only parses HTTP requests and calls services:
- `src/services/transfers.js` — `listTransfers`, `recordTransfer`, `isDatabaseConfigured`.
- `src/services/billing.js` — `getBillingStatus`, `createCheckout` (blocks duplicate checkout if already active), `processWebhook`.
- `src/services/support.js` — `submitBug` (validates title/details/contact email), `chatWithSupport`.
- `src/services/jobs.js` — `enqueueJob`, `listJobs`.

Then `src/api/routes.js` simply wires each HTTP route (`POST /api/bugs`, `POST /api/chat`, `POST /api/billing/checkout`, `GET /api/billing/status`, `POST /api/billing/webhook`) to those services!

---

## Check

Verify Architecture Rule #2 automatically:

```bash
cd "/Users/hao/Desktop/all my projects/photo-migrate"
node --test tests/master-features.test.js
```

You should see `✔ src/api/routes.js does not import src/db directly (Architecture Rule #2)`.

---

**Previous:** [← Database](03-database.md) · **Next:** [SHA-256 worker & AI support →](05-worker-and-ai.md)

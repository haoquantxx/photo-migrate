# API routes

`auth.js` is the shared account security gatekeeper adapted from music-migrate. `routes.js` contains the photo product endpoints; `server.js` runs auth middleware before dispatching each route.

Routes accept JSON and return JSON unless noted. Account routes use Supabase Auth access/refresh cookies (`pm_at` and `pm_rt`) plus the double-submit CSRF cookie/header (`pm_csrf`). Authenticated database reads and writes use the user's JWT and anon key so Postgres RLS scopes rows. Browser POSTs are same-origin checked; sign-in, sign-up, native reports, and chat submissions have in-memory rate limits.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Reports whether optional integrations are configured. |
| `POST /api/auth/signup` | Creates a Supabase email account with generic confirmation responses to reduce account enumeration. |
| `POST /api/auth/signin` | Authenticates email/password and sets HttpOnly access/refresh cookies. |
| `POST /api/auth/signout` | Clears auth cookies. |
| `POST /api/auth/forgot` | Sends a password recovery email with a generic response. |
| `POST /api/auth/reset` | Updates the password after the user follows a recovery link. |
| `POST /api/auth/refresh` | Rotates Supabase access and refresh tokens. |
| `POST /api/auth/exchange` | Trades email-link tokens from the URL fragment for HttpOnly cookies. |
| `GET /api/me` | Returns signed-in account identity and recent transfer labels. |
| `POST /api/transfers` | Adds a transfer note to the authenticated account. |
| `POST /api/support/native-tickets` | Stores a bug report sent from the native Mac app without requiring a website account; limited to three submissions per IP per minute. |
| `POST /api/support/chat` | Replies using configured OpenAI, Anthropic, or Gemini; directs the user to native reporting when unconfigured and records the conversation. |
| `POST /api/billing/checkout` | Creates a Stripe subscription checkout session. |
| `GET /api/billing/status` | Returns the signed-in user's stored subscription status. |
| `POST /api/billing/webhook` | Validates Stripe's signature and records subscription changes. |

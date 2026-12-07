# Architecture

The app follows the same small-module Node layout as the music-migrate project. Node's built-in HTTP, filesystem, crypto, and fetch APIs keep the runtime dependency-free. The browser only talks to this server; secrets never enter `public/`.

## Reused from music-migrate

The shared email-auth gatekeeper, CSRF/session handling, request context, rate limiter, and account UI were ported from music-migrate. Its auth stylesheet is reused directly; the marketing and workspace styles keep the same gradient landing page, typography, account card, rail, topbar, buttons, and responsive behavior. The PostgREST repository follows the source project's per-user JWT plus row-level security pattern, and the support model client adapts its multi-provider request, retry, and response-normalization approach. Music-only playlists, provider OAuth, sorting, and catalog matching were left out of the photo app.

The music project has no working durable job queue: its worker entry point deliberately exits with a setup message until atomic claims, retries, checkpoints, and secure credential handoff exist. Photo Migrate keeps the same fail-fast boundary because iPhone import runs on the user's Mac. Stripe was added as a photo-specific integration because the source project only documents a future payment boundary.

## Request path

`src/server.js` loads the project environment, creates the HTTP server, runs the shared auth gatekeeper, handles Stripe's raw-body webhook route, delegates `/api/*` requests, and serves an explicit set of static files. `src/api/routes.js` validates request bodies and dispatches work to services. AI provider calls are normalized in `src/ai/model-client.js`.

## Accounts and database

Supabase Auth validates email/password credentials and issues access tokens. The server stores those tokens in `HttpOnly`, `SameSite=Lax`, `Secure` cookies and rotates access/refresh sessions. State-changing account requests use a constant-time double-submit CSRF check. Authenticated database reads and writes use the caller's JWT plus the anon key, leaving row isolation to forced Postgres RLS policies. The server-only secret key is limited to Stripe webhooks and native bug-report insertion.

## Transfer boundary

The existing Swift command runs on the user's Mac and reads the iPhone over USB. Its `report-bug` command opens a native macOS window and posts text to the rate-limited support API. The website does not accept photo uploads or remotely invoke a person's terminal. The first web release does not yet schedule device work in a cloud worker. `src/jobs/` defines the future boundary for durable jobs if a desktop companion is added.

## Billing and support

The server creates Stripe Checkout sessions from a configured recurring Price. Stripe webhooks are verified against the unmodified request body before subscription state is stored. The AI support endpoint sends only the user's typed support question to the configured OpenAI, Anthropic, or Gemini provider. Native app bug reports and chat transcripts are saved as support tickets. Configure retention and an operator workflow before opening public signups.

## Data flow

```text
Browser → Node HTTP server → Auth/API routes → services
                                      ├── Supabase Auth + Postgres
                                      ├── Stripe Checkout + webhooks
                                      └── OpenAI / Anthropic / Gemini support (optional)
Mac app → native report window → support API
Mac + iPhone → Swift CLI → local destination folder
```

See [docs/api-routes.md](docs/api-routes.md) for route behavior and [SETUP.md](SETUP.md) for setup commands.

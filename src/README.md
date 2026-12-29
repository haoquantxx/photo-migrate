# Source layout

- `server.js`: HTTP entry point, static allowlist, and error boundary.
- `api/`: route handling and input validation.
- `services/`: provider-independent business rules (future home for transfer orchestration).
- `integrations/`: Supabase Auth and Stripe provider calls.
- `ai/`: optional AI support prompt and response handling.
- `db/`: Supabase Postgres repository functions.
- `storage/`: future streaming storage adapters; the current app does not accept media uploads.
- `jobs/`: future durable cloud-job handlers. iPhone transfer currently runs locally through Swift.
- `lib/`: environment configuration and HTTP helpers.

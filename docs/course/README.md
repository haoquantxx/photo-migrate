# Photo Migrate — Full-Stack Course Guide

Build **Photo Migrate** from an empty folder: a local-first iPhone-to-Mac photo transfer toolkit paired with a Supabase + Stripe + AI Support web portal.

---

## Course Sidebar

### Getting started
1. [Introduction](01-introduction.md) — Local-first architecture and how every piece fits together
2. [Project setup](02-project-setup.md) — Folder layout, `package.json`, `src/lib/*`, and first `/api/health` check

### Database, Auth & Billing
3. [Database](03-database.md) — `supabase/schema.sql`, RLS, and `src/db/supabase-store.js`
4. [Auth, billing & services](04-auth-and-billing.md) — `src/api/auth.js`, Stripe Checkout/Webhooks, and strict `src/services/*` separation

### Verification Worker & AI
5. [SHA-256 worker & AI support](05-worker-and-ai.md) — `checksum.js`, `verify-transfer.js`, `src/worker.js`, and `src/ai/index.js`

### Website & Verification
6. [Website, dashboard & tests](06-website-and-tests.md) — Marketing page, dashboard, Bug Modal, Floating Chat, and `npm test`

### Evals & Deployment
7. [Evals & automated tests](07-evals.md) — Running `npm test` (11 checks) before every deploy
8. [Server setup](08-server-setup.md) — SSH keys, VPS firewall, non-root user, and Supabase network restrictions
9. [Deploy with Docker](09-deploy-with-docker.md) — One image, two Docker Compose services (`api` + `worker`)

# Changelog

## 0.1.0 — 2026-12-06

- Added a full-stack web app scaffold with marketing, auth, and account dashboard pages to complement the existing local Swift transfer tool.
- Added Supabase Auth/Postgres, Stripe Checkout/webhook, AI support, and trouble-ticket integration boundaries and environment templates.
- Added a from-scratch macOS setup notebook and architecture/API documentation so another developer can recreate the project.
- Added an in-app native macOS bug report window and anonymous, rate-limited support endpoint; the website dashboard no longer hosts the bug report form.
- Restyled the marketing, account, and dashboard pages around music-migrate's gradient hero, dark account card, workspace rail, system typography, and responsive light/dark surfaces.
- Audited the source project and removed music-only auth routes and copy; reused its landing/workspace CSS, auth shell, session security, request context, and worker fail-fast behavior.
- Made the default settings file project-specific (`.photo-migrate.env`) so starting Photo Migrate cannot silently read a neighboring project's `.env`.

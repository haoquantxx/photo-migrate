# Introduction

Build a local-first iPhone photo migration product where your actual photos and videos never leave your Mac, while a Node.js + Supabase + Stripe web portal handles marketing, user accounts, paid Pro status, transfer history, bug reports, and AI support chat.

---

## How it works

1. The native Mac toolkit (`iPhone_Photo_Toolkit/`) imports photos over USB and verifies every file locally with SHA-256.
2. The web portal (`src/server.js` + `public/`) stores only lightweight metadata: who is logged in, who is a paid Pro user, transfer notes, and support tickets.
3. Strict separation of concerns: `src/api/routes.js` **never** imports `src/db/` directly — it only calls `src/services/*`.
4. Heavy verification jobs run in `src/worker.js` so the web server stays fast.

---

**Next:** [Project setup →](02-project-setup.md)

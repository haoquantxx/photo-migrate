# Photo Migrate

A local-first iPhone photo transfer app with a web dashboard for accounts, transfer history, billing, and product support. Original photos stay on your Mac: the web app stores account and job metadata, never photo bytes.

## Start here

Follow [SETUP.md](SETUP.md) for copyable macOS Terminal commands, including Node installation, environment setup, database creation, and local launch. [ARCHITECTURE.md](ARCHITECTURE.md) explains the server, worker, database, and provider boundaries. See [CHANGELOG.md](CHANGELOG.md) for project changes.

## What is included

- Marketing site, account pages, and a private dashboard.
- Email accounts through Supabase Auth, with user-owned transfer records in Supabase Postgres.
- Stripe Checkout session creation and signed webhook handling for subscriptions.
- Optional OpenAI, Anthropic, or Gemini support chat, with a clear setup path when no key is configured.
- Trouble reports stored as support tickets in the database.
- The existing native macOS Swift tool for importing and verifying iPhone media.
- A native macOS bug report window launched with `iPhoneMediaTool report-bug`; bug reports do not need a website account.

The current product connects the website to the local transfer workflow through transfer records and setup guidance. A hosted website cannot reach into a visitor's Mac or start its local CLI; users run the transfer command on their own Mac. Photos remain local throughout.

## Local development

Requires macOS and Node.js 20+. The server and browser app use Node built-ins and have no npm dependencies.

```sh
npm start
```

Open <http://127.0.0.1:8787>. Follow [SETUP.md](SETUP.md) to create a project-specific environment file and configure Supabase, Stripe, and an optional AI provider. The Swift transfer command and safety requirements are in [iPhone Photo Toolkit](iPhone_Photo_Toolkit/README.md).

## Project layout

```text
photo-migrate/
├── .photo-migrate.env       # Local settings; ignored by Git
├── .env.example             # Safe settings template
├── .gitignore
├── package.json
├── README.md
├── SETUP.md                 # macOS Terminal setup notebook
├── ARCHITECTURE.md
├── CHANGELOG.md
├── public/
│   ├── index.html           # Marketing site
│   ├── dashboard.html       # Account workspace, billing, and support chat
│   ├── auth.html
│   ├── privacy.html
│   ├── terms.html
│   ├── setup.html
│   ├── css/                 # Shared landing, workspace, and auth styles
│   └── js/                  # Shared account UI and photo dashboard behavior
├── src/
│   ├── server.js
│   ├── worker.js            # Fail-fast until a durable queue exists
│   ├── api/
│   ├── services/
│   ├── integrations/
│   ├── ai/
│   ├── db/
│   ├── storage/
│   ├── jobs/
│   └── lib/
├── supabase/                # Postgres schema and migrations
├── tests/
├── docs/
├── temp/                    # Local scratch files; ignored
└── iPhone_Photo_Toolkit/    # Native macOS tool and in-app bug report window
```

The app is self-hostable. Do not commit `.photo-migrate.env`, `.env` files, customer data, photos, credentials, or local transfer manifests.

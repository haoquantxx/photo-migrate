# Build and run on macOS

This notebook starts with a clean Mac account and ends with the local website running. Photos stay on the Mac; the web application stores account and transfer metadata only.

## 1. Install tools

Open Terminal. Install Apple's command-line tools and Homebrew if they are not already present:

```sh
xcode-select --install
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Install Git and Node.js 20 (npm is included):

```sh
brew install git node
node --version
npm --version
```

The Swift photo transfer binary uses Apple's ImageCaptureCore and IOKit frameworks, so compile it on macOS with Xcode Command Line Tools.

## 2. Get the source

If you already have this folder, use its path in the `cd` command. To clone a published repository, replace the example URL with the repository URL:

```sh
git clone https://github.com/YOUR-ACCOUNT/photo-migrate.git
cd photo-migrate
```

For an existing checkout:

```sh
cd "$HOME/Desktop/photo-migrate"
```

## 3. Configure local settings

```sh
cp .env.example .photo-migrate.env
export PHOTO_MIGRATE_ENV="$PWD/.photo-migrate.env"
```

Edit `.photo-migrate.env` in a text editor. The app can start without external credentials; only the corresponding integrations remain disabled. Never paste secrets into source files or commit either env file. This project-specific filename keeps the app from loading another project's `.env` by accident.

```sh
open -a TextEdit .photo-migrate.env
```

## 4. Create the database and accounts

1. Create a project in the [Supabase dashboard](https://supabase.com/dashboard).
2. In **Project Settings → API**, copy the project URL, publishable/anon key, and service role key into `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `.photo-migrate.env`. The service role/secret key is a secret and must stay on the server. Normal user data operations use the signed-in user's JWT with the anon key and are restricted by Postgres RLS.
3. In **SQL Editor**, create a new query and paste the contents of `supabase/schema.sql`. Run it once to create transfer, support ticket, and subscription tables plus row-level security policies. Supabase Auth owns email account records. For a database created before native reports were added, run `supabase/migrations/20261206120000_native_bug_reports.sql` to permit reports without a website account.
4. In **Authentication → URL Configuration**, set the local site URL to `http://127.0.0.1:8787`. Enable email/password sign-in. For local testing, configure email confirmation according to your Supabase project settings.

## 5. Optional payment setup

1. Create a Stripe account and use **test mode** first.
2. Create a recurring product price in Stripe Dashboard → Product catalog.
3. Copy the test secret key and recurring Price ID to `STRIPE_SECRET_KEY` and `STRIPE_PRICE_ID` in `.photo-migrate.env`.
4. For local webhook development, install Stripe CLI (`brew install stripe/stripe-cli/stripe`), authenticate (`stripe login`), then forward events:

```sh
stripe listen --forward-to 127.0.0.1:8787/api/billing/webhook
```

Copy the CLI's `whsec_...` value to `STRIPE_WEBHOOK_SECRET` in `.photo-migrate.env`. Select `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted` for a deployed webhook. Do not use live keys until the product, refund policy, and subscription terms are ready.

## 6. Optional AI support

Choose `AI_PROVIDER=openai`, `anthropic`, or `gemini`, set `AI_MODEL` to a model available to that provider, and add its matching key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY`) to `.photo-migrate.env`. Without a key, the support panel explains that AI chat is not configured; bug reports are submitted from the native Mac app.

## 7. Start the application

There are no npm packages to download for the web app; its server uses Node built-ins. Start it with:

```sh
npm start
```

Open <http://127.0.0.1:8787>. Sign up at `/auth.html`, then use `/dashboard.html` for your account, transfer log, billing, and support chat. Bug reports use the native Mac app window described below. Stop the server with Control-C.

## 8. Build and use the iPhone transfer tool

Compile the native command-line program:

```sh
cd iPhone_Photo_Toolkit
swiftc -O iPhoneMediaTool.swift -framework AppKit -framework ImageCaptureCore -framework IOKit -o iPhoneMediaTool
```

Connect and unlock the iPhone, then import to a folder you control:

```sh
mkdir -p "$HOME/Pictures/iPhone Import"
./iPhoneMediaTool import "$HOME/Pictures/iPhone Import" --organize year-month --verify sha256
```

To open the native bug report window from the same folder (with the web server running):

```sh
PHOTO_MIGRATE_SUPPORT_URL="http://127.0.0.1:8787/api/support/native-tickets" ./iPhoneMediaTool report-bug
```

Keep the web server running while submitting. For an installed app, set `PHOTO_MIGRATE_SUPPORT_URL` to your deployed HTTPS endpoint.

Keep a second backup before deleting anything from the iPhone. Deletion requires the explicit environment-variable confirmations documented in [iPhone_Photo_Toolkit/README.md](iPhone_Photo_Toolkit/README.md).

## 9. Recreate a clean database

The schema is the source of truth. In a fresh Supabase project, run `supabase/schema.sql` in SQL Editor. For local Postgres via Docker, install Docker Desktop, then create a database and apply the schema:

```sh
brew install --cask docker
open -a Docker
docker run --name photo-migrate-db -e POSTGRES_PASSWORD=local-only -e POSTGRES_DB=photo_migrate -p 5432:5432 -d postgres:16
docker exec -i photo-migrate-db psql -U postgres -d photo_migrate < supabase/local-bootstrap.sql
docker exec -i photo-migrate-db psql -U postgres -d photo_migrate < supabase/schema.sql
```

The app's account and hosted API integrations expect Supabase Auth/PostgREST, so a plain local Postgres instance is useful for schema study but does not replace Supabase for sign-in. The local bootstrap supplies minimal Auth objects only so the shared schema can be inspected.

## Troubleshooting

- `node: command not found`: close and reopen Terminal after `brew install node`, then check `node --version`.
- `Address already in use`: set another `PORT` in `.photo-migrate.env`, then open that port in the browser.
- Sign-up or ticket saving says the database is unavailable: confirm the three Supabase values in `.photo-migrate.env` and that `supabase/schema.sql` ran successfully.
- Checkout or AI support is unavailable: check the matching provider key in `.photo-migrate.env`, restart the server, and inspect the Terminal error.
- iPhone is not found: unlock it, accept **Trust This Computer**, reconnect the cable, and retry.

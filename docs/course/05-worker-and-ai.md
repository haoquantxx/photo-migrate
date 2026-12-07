# SHA-256 worker & AI support

Build local SHA-256 file verification (`src/storage/checksum.js`), the background worker (`src/worker.js`), and the unified AI support router (`src/ai/index.js`).

By the end of this page your app verifies files in the background without blocking HTTP traffic and answers support questions through OpenAI, Anthropic, or Gemini.

---

### Step 1: SHA-256 storage helper (`src/storage/checksum.js`)

`sha256File(filePath)` streams a photo or video archive from disk in chunks so even multi-gigabyte iPhone videos hash cleanly without running out of RAM. `readLocalJson` / `writeLocalJson` manage the local job queue in `temp/`.

### Step 2: Handler & Worker (`verify-transfer.js` → `src/worker.js`)

- `src/jobs/handlers/verify-transfer.js` — `handleVerifyTransfer(job)` runs `sha256File(job.archive_path)` if a file path was provided, or records manifest verification.
- `src/worker.js` — `runOnce()` claims one `queued` job, runs `handleVerifyTransfer`, and updates its status to `completed` or `failed`. `startWorker()` polls every 3 seconds when you run `npm run worker`.

### Step 3: AI Isolation (`src/ai/model-client.js` → `support.js` → `index.js`)

- `model-client.js` normalizes responses from OpenAI, Anthropic, and Gemini (`outputText`).
- `support.js` applies Photo Migrate's support instructions (`answer(question)`).
- `src/ai/index.js` routes all AI requests through one `switch (provider)` statement (`openai`, `anthropic`, `gemini`).

---

## Check

```bash
cd "/Users/hao/Desktop/all my projects/photo-migrate"
node --test tests/master-features.test.js
```

You should see `✔ checksum.sha256Buffer and worker.runOnce() verify queued jobs cleanly`.

---

**Previous:** [← Auth, billing & services](04-auth-and-billing.md) · **Next:** [Website, dashboard & tests →](06-website-and-tests.md)

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const checksum = require('../src/storage/checksum');
const jobs = require('../src/services/jobs');
const worker = require('../src/worker');

test('photo-migrate has all Master Prompt public files and service/storage/jobs layers', () => {
  const root = path.resolve(__dirname, '..');
  for (const rel of [
    'public/index.html',
    'public/dashboard.html',
    'public/auth.html',
    'public/privacy.html',
    'public/terms.html',
    'public/css/landing.css',
    'public/css/app.css',
    'public/css/auth.css',
    'public/js/landing.js',
    'public/js/dashboard.js',
    'public/js/auth-ui.js',
    'src/ai/index.js',
    'src/services/transfers.js',
    'src/services/billing.js',
    'src/services/support.js',
    'src/services/jobs.js',
    'src/storage/checksum.js',
    'src/jobs/handlers/verify-transfer.js',
    'src/worker.js',
    'supabase/schema.sql',
    'docs/api-routes.md',
  ]) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `Missing ${rel}`);
  }
});

test('src/api/routes.js does not import src/db directly (Architecture Rule #2)', () => {
  const routesSource = fs.readFileSync(path.resolve(__dirname, '../src/api/routes.js'), 'utf8');
  assert.doesNotMatch(routesSource, /\.\.\/db\//);
});

test('checksum.sha256Buffer and worker.runOnce() verify queued jobs cleanly', async () => {
  const hash = checksum.sha256Buffer(Buffer.from('photo-migrate'));
  assert.equal(hash.length, 64);

  const job = await jobs.enqueueJob({ id: 'test-user' }, { label: 'December Camera Roll' });
  assert.equal(job.status, 'queued');

  const outcome = await worker.runOnce();
  assert.equal(outcome.processed, true);
  assert.equal(outcome.result.verified, true);
});

test('dashboard.html contains bug modal and floating support chat widget', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../public/dashboard.html'), 'utf8');
  assert.match(html, /bug-dialog/);
  assert.match(html, /support-chat-panel/);
});

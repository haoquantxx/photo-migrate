const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAuth, setFetchForTests, parseCookies } = require('../src/api/auth');
const { createSupabaseStore } = require('../src/db/supabase-store');
const { outputText } = require('../src/ai/model-client');

test('shared account cookie parser handles empty values and token values', () => {
  assert.deepEqual(parseCookies('pm_at=abc.def; pm_rt=; pm_csrf=xyz'), { pm_at: 'abc.def', pm_rt: '', pm_csrf: 'xyz' });
});

test('shared auth middleware rejects state changes without the CSRF double-submit token', async () => {
  const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY };
  process.env.SUPABASE_URL = 'https://project.example';
  process.env.SUPABASE_ANON_KEY = 'sb_publishable_test';
  let response;
  const req = { method: 'POST', headers: { origin: 'http://127.0.0.1:8787' }, socket: { remoteAddress: '127.0.0.1' } };
  const res = { headers: {}, setHeader(key, value) { this.headers[key] = value; }, getHeader(key) { return this.headers[key]; } };
  const auth = createAuth();
  try {
    const handled = await auth.beforeRoute(req, res, new URL('http://127.0.0.1:8787/api/auth/signin'), {}, { send(_res, status, body) { response = { status, body }; } });
    assert.equal(handled, true);
    assert.equal(response.status, 403);
    assert.equal(response.body.code, 'CSRF');
    assert.ok(res.headers['Set-Cookie'].some(cookie => cookie.startsWith('pm_csrf=')));
  } finally {
    setFetchForTests(null);
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previous.key;
  }
});

test('shared auth middleware protects account routes while leaving native reports available', async () => {
  const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY };
  process.env.SUPABASE_URL = 'https://project.example';
  process.env.SUPABASE_ANON_KEY = 'sb_publishable_test';
  const auth = createAuth();
  const createResponse = () => ({
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    getHeader(key) { return this.headers[key]; },
  });
  try {
    for (const [method, route] of [
      ['GET', '/api/me'],
      ['POST', '/api/transfers'],
      ['POST', '/api/support/chat'],
      ['POST', '/api/billing/checkout'],
      ['GET', '/api/billing/status'],
    ]) {
      const req = { method, headers: method === 'GET' ? {} : { origin: 'http://127.0.0.1:8787', 'x-csrf-token': 'csrf-token-value-123456', cookie: 'pm_csrf=csrf-token-value-123456' }, socket: { remoteAddress: '127.0.0.1' } };
      const res = createResponse();
      let result;
      const handled = await auth.beforeRoute(req, res, new URL(`http://127.0.0.1${route}`), {}, {
        send(_res, status, body) { result = { status, body }; },
      });
      assert.equal(handled, true, `${method} ${route} should be stopped by auth middleware`);
      assert.equal(result.status, 401, `${method} ${route} should require an account`);
      assert.equal(result.body.code, 'AUTH_REQUIRED');
    }

    const report = await auth.beforeRoute(
      { method: 'POST', headers: {}, socket: { remoteAddress: '127.0.0.1' } },
      createResponse(),
      new URL('http://127.0.0.1/api/support/native-tickets'),
      {},
      { send() { assert.fail('anonymous native reports should pass through auth middleware'); } },
    );
    assert.equal(report, false);
  } finally {
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previous.key;
  }
});

test('PostgREST uses the signed-in JWT and user id filter for transfer reads', async () => {
  const previousFetch = global.fetch;
  let captured;
  global.fetch = async (url, options) => { captured = { url, options }; return new Response('[]', { status: 200 }); };
  const store = createSupabaseStore({ url: 'https://project.example', anonKey: 'sb_publishable_test', secretKey: 'sb_secret_test' });
  try {
    await store.listTransfers({ id: '11111111-1111-4111-8111-111111111111', accessToken: 'user-jwt' });
    assert.match(captured.url, /user_id=eq\.11111111-1111-4111-8111-111111111111/);
    assert.equal(captured.options.headers.apikey, 'sb_publishable_test');
    assert.equal(captured.options.headers.authorization, 'Bearer user-jwt');
  } finally { global.fetch = previousFetch; }
});

test('server-only subscription writes use a secret key without treating it as a JWT', async () => {
  const previousFetch = global.fetch;
  let captured;
  global.fetch = async (_url, options) => { captured = options; return new Response('[]', { status: 200 }); };
  const store = createSupabaseStore({ url: 'https://project.example', anonKey: 'sb_publishable_test', secretKey: 'sb_secret_test' });
  try {
    await store.saveSubscription('11111111-1111-4111-8111-111111111111', 'cus_test', 'sub_test', 'active');
    assert.equal(captured.headers.apikey, 'sb_secret_test');
    assert.equal(captured.headers.authorization, undefined);
  } finally { global.fetch = previousFetch; }
});

test('support response adapters normalize OpenAI, Anthropic, and Gemini output', () => {
  assert.equal(outputText('openai', { output_text: 'OpenAI reply' }), 'OpenAI reply');
  assert.equal(outputText('anthropic', { content: [{ type: 'text', text: 'Claude reply' }] }), 'Claude reply');
  assert.equal(outputText('gemini', { candidates: [{ content: { parts: [{ text: 'Gemini reply' }] } }] }), 'Gemini reply');
});

test('user-owned tables enable and force row-level security', () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'supabase/schema.sql'), 'utf8');
  for (const table of ['transfers', 'support_tickets', 'subscriptions']) {
    assert.match(schema, new RegExp(`alter table public\\.${table} force row level security`));
    assert.match(schema, new RegExp(`auth\\.uid\\(\\)\\) = user_id`));
  }
});

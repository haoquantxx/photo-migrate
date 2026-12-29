'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { startServer, server } = require('../src/server');
const adapter = require('../src/auth/adapter');
const waitlist = require('../src/waitlist');

const ROOT = path.resolve(__dirname, '..');

function request(port, pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: pathname,
      method: options.method || 'GET',
      headers: options.headers || {},
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test('front pages render waitlist copy and hide placeholders', async () => {
  const pages = ['/', '/signin', '/signup', '/forgot-password', '/reset-password', '/check-email', '/verify-email', '/privacy', '/terms', '/contact'];
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '8791';
  const listening = startServer();
  await new Promise((resolve) => listening.once('listening', resolve));
  try {
    for (const route of pages) {
      const res = await request(8791, route);
      assert.equal(res.status, 200, `${route} should render`);
      assert.match(res.body, /photo migrate/);
      assert.match(res.body, /Sign in/);
      assert.doesNotMatch(res.body, /\[PLACEHOLDER\]|\[CONFIRM\]/);
      assert.doesNotMatch(res.body, /\$\d/);
    }
    const home = await request(8791, '/');
    assert.match(home.body, /Move your iPhone photos to your Mac, and know what made it\./);
    assert.match(home.body, /\/signup\?product=photo-migrate&amp;intent=waitlist/);
    assert.match(home.body, /<span>Join the waitlist<\/span>/);
    assert.doesNotMatch(home.body, /href="\/privacy"|href="\/terms"/);
    assert.match(home.body, /Not yet\. Join the waitlist to be first in line\./);
    assert.doesNotMatch(home.body, /we'll email you|We'll email you|OS X Daily|Camera disconnected while importing/);
    const signin = await request(8791, '/signin');
    assert.match(signin.body, /<span>Create account<\/span>/);
    const signinHeader = signin.body.split('</header>')[0];
    assert.doesNotMatch(signinHeader, /<span>Sign in<\/span>/);
    const signup = await request(8791, '/signup');
    assert.match(signup.body, /<span>Sign in<\/span>/);
    assert.doesNotMatch(signup.body, /href="\/privacy"|href="\/terms"/);
    const privacy = await request(8791, '/privacy');
    assert.match(privacy.body, /being finalised/);
    const terms = await request(8791, '/terms');
    assert.match(terms.body, /being finalised/);
    const missing = await request(8791, '/api/waitlist', { method: 'POST' });
    assert.notEqual(missing.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('signed-out visitors to /app and /waitlist/confirmed are redirected to sign-in', async () => {
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '8792';
  const listening = startServer();
  await new Promise((resolve) => listening.once('listening', resolve));
  try {
    const app = await request(8792, '/app');
    assert.equal(app.status, 302);
    assert.match(app.headers.location, /^\/signin/);
    const list = await request(8792, '/waitlist/confirmed?product=photo-migrate');
    assert.equal(list.status, 302);
    assert.match(list.headers.location, /^\/signin/);
    const account = await request(8792, '/account');
    assert.equal(account.status, 302);
    assert.match(account.headers.location, /^\/signin/);
    const join = await request(8792, '/waitlist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(join.status, 401);
    const del = await request(8792, '/account/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"confirm":"DELETE"}' });
    assert.equal(del.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('auth adapter uses mocked Supabase REST and reports closed when unset', async () => {
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_ANON_KEY,
    base: process.env.APP_BASE_URL,
  };
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  await assert.rejects(() => adapter.signIn({ email: 'a@example.com', password: 'abcdefghij1' }), /isn't open yet/);

  process.env.SUPABASE_URL = 'https://project.example';
  process.env.SUPABASE_ANON_KEY = 'sb_publishable_test';
  process.env.APP_BASE_URL = 'http://127.0.0.1:8787';
  const calls = [];
  adapter.setFetchForTests(async (url) => {
    calls.push(String(url));
    if (String(url).includes('/token?grant_type=password')) {
      return new Response(JSON.stringify({ access_token: 'tok', user: { email: 'pat@example.com' } }), { status: 200 });
    }
    if (String(url).includes('/user')) {
      return new Response(JSON.stringify({ email: 'pat@example.com' }), { status: 200 });
    }
    if (String(url).includes('/signup')) {
      return new Response(JSON.stringify({ user: { email: 'pat@example.com' } }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  });
  try {
    const signedIn = await adapter.signIn({ email: 'pat@example.com', password: 'abcdefghij1' });
    assert.equal(signedIn.ok, true);
    const user = await adapter.getUser('tok');
    assert.deepEqual(user, { email: 'pat@example.com' });
    const created = await adapter.signUp({ email: 'pat@example.com', password: 'abcdefghij1' });
    assert.equal(created.ok, true);
    assert.equal(typeof adapter.onAuthChange(() => {}), 'function');
    assert.ok(calls.some((url) => url.includes('/auth/v1/token?grant_type=password')));
  } finally {
    adapter.setFetchForTests(null);
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previous.key;
    if (previous.base === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previous.base;
  }
});

test('join_waitlist calls the shared RPC and never fakes success', async () => {
  const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY };
  process.env.SUPABASE_URL = 'https://project.example';
  process.env.SUPABASE_ANON_KEY = 'sb_publishable_test';
  let captured;
  waitlist.setFetchForTests(async (url, options) => {
    captured = { url, options };
    return new Response(null, { status: 204 });
  });
  try {
    const ok = await waitlist.joinWaitlist({
      product: 'photo-migrate',
      email: 'Pat@Example.com',
      accessToken: 'user-jwt',
    });
    assert.equal(ok.ok, true);
    assert.match(captured.url, /\/rest\/v1\/rpc\/join_waitlist$/);
    assert.equal(captured.options.headers.Authorization, 'Bearer user-jwt');
    const body = JSON.parse(captured.options.body);
    assert.deepEqual(body, { p_product: 'photo-migrate' });
    assert.equal(body.p_email, undefined);
    assert.equal(body.p_consent, undefined);

    waitlist.setFetchForTests(async () => new Response('Could not find the function', { status: 404 }));
    const missing = await waitlist.joinWaitlist({
      product: 'photo-migrate',
      email: 'pat@example.com',
      accessToken: 'user-jwt',
    });
    assert.equal(missing.ok, false);
    assert.equal(missing.notOpen, true);
  } finally {
    waitlist.setFetchForTests(null);
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previous.key;
  }
});

test('copy file ships no bracket markers and uses the plain product name', () => {
  const copy = fs.readFileSync(path.join(ROOT, 'public/copy.json'), 'utf8');
  assert.doesNotMatch(copy, /\[PLACEHOLDER\]|\[CONFIRM\]/);
  assert.match(copy, /"productName": "photo migrate"/);
  const home = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.doesNotMatch(home, /photomigrate|Photo Migrate/);
  assert.match(home, /photo migrate/);
  const confirmed = fs.readFileSync(path.join(ROOT, 'public/waitlist-confirmed.html'), 'utf8');
  assert.doesNotMatch(confirmed, /we'll email you|We'll email you/);
  const account = fs.readFileSync(path.join(ROOT, 'public/account.html'), 'utf8');
  assert.match(account, /btn-danger/);
  assert.match(account, /account-danger/);
});

test('browser waitlist code posts to /waitlist and never calls the RPC', () => {
  const adapterJs = fs.readFileSync(path.join(ROOT, 'public/js/auth-adapter.js'), 'utf8');
  assert.match(adapterJs, /post\('\/waitlist'/);
  assert.doesNotMatch(adapterJs, /rpc\/join_waitlist/);
  const pageJs = fs.readFileSync(path.join(ROOT, 'public/js/waitlist-page.js'), 'utf8');
  assert.match(pageJs, /join_waitlist\('photo-migrate'\)/);
  const dashboard = fs.readFileSync(path.join(ROOT, 'public/dashboard.html'), 'utf8');
  assert.match(dashboard, /id="billing" hidden/);
});

test('account deletion stays honest when the back end is missing', async () => {
  const account = require('../src/account');
  const missing = await account.deleteAccount({ accessToken: 'tok', confirm: 'DELETE' });
  assert.equal(missing.ok, false);
  assert.equal(missing.unavailable, true);
});

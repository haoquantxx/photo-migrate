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
    assert.match(home.body, /A photo transfer that picks up where it stopped\./);
    assert.match(home.body, /\/signup\?product=photo-migrate&amp;intent=waitlist/);
    assert.match(home.body, /<span>Join the waitlist<\/span>/);
    assert.match(home.body, /It will copy only the iPhone photos your Mac doesn't have yet, check every file, and pick up again if the connection drops\./);
    assert.match(home.body, /Only missing items will move, every file will be checked, transfers will resume after a drop\. Waitlist\./);
    assert.match(home.body, /Can I use photo migrate now\?/);
    assert.match(home.body, /A record of what transferred\./);
    assert.match(home.body, /Your photos stay on your devices\./);
    assert.match(home.body, /Planned Mac app — today's tool is command-line\./);
    assert.match(home.body, /hero-v2\/photo-migrate-desktop-1600x1200-light\.png/);
    assert.match(home.body, /Each file will be verified on disk/);
    assert.doesNotMatch(home.body, /Each file is verified on disk/);
    assert.match(home.body, /Sign-up is 16\+\. By creating an account you agree to the <a href="\/terms">Terms<\/a> and <a href="\/privacy">Privacy Policy<\/a>\./);
    assert.doesNotMatch(home.body, /Creating an account adds you to the photo migrate waitlist/);
    assert.match(home.body, /href="\/contact">Privacy<\/a>/);
    assert.match(home.body, /href="\/contact">Terms<\/a>/);
    assert.match(home.body, /href="\/contact">Contact<\/a>/);
    assert.match(home.body, /Not yet\. You can join the waitlist now\./);
    assert.match(home.body, /photo migrate: move iPhone photos to your Mac \| Waitlist/);
    assert.doesNotMatch(home.body, /we'll email you|We'll email you|hear when it opens|tell you when it opens|OS X Daily|Camera disconnected while importing/);
    assert.match(home.body, /aria-controls="site-menu"/);
    const signin = await request(8791, '/signin');
    assert.match(signin.body, /<span>Create account<\/span>/);
    assert.match(signin.body, /<span>Sign in<\/span>/);
    const signup = await request(8791, '/signup');
    assert.match(signup.body, /<span>Sign in<\/span>/);
    assert.match(signup.body, /I'm 16 or older/);
    assert.match(signup.body, /Sign-up is 16\+\. By creating an account you agree to the <a href="\/terms">Terms<\/a> and <a href="\/privacy">Privacy Policy<\/a>\./);
    assert.match(signup.body, /data-signup-plain>Create a free account/);
    assert.match(signup.body, /data-signup-waitlist hidden>Creating an account adds you to the photo migrate waitlist/);
    const setup = await request(8791, '/setup.html');
    assert.equal(setup.status, 200);
    assert.match(setup.body, /photo migrate/);
    assert.doesNotMatch(setup.body, /Photo Migrate/);
    const authUi = await request(8791, '/js/auth-ui.js');
    assert.doesNotMatch(authUi.body, /Photo Migrate/);
    const landingJs = await request(8791, '/js/landing.js');
    assert.doesNotMatch(landingJs.body, /Photo Migrate/);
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
    assert.equal(app.headers.location, '/');
    const dash = await request(8792, '/dashboard.html');
    assert.equal(dash.status, 302);
    assert.equal(dash.headers.location, '/');
    const list = await request(8792, '/waitlist/confirmed?product=photo-migrate&state=already-on-list');
    assert.equal(list.status, 302);
    assert.match(list.headers.location, /^\/signin/);
    const account = await request(8792, '/account');
    assert.equal(account.status, 302);
    assert.match(account.headers.location, /^\/signin/);
    const billing = await request(8792, '/api/billing/status');
    assert.equal(billing.status, 404);
    const join = await request(8792, '/waitlist', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:8792' }, body: '{}' });
    assert.equal(join.status, 403);
    const del = await request(8792, '/account/delete', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:8792' }, body: '{"confirm":"DELETE"}' });
    assert.equal(del.status, 403);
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
  assert.match(confirmed, /You're on the list for photo migrate\./);
  assert.match(confirmed, /Your account is already on the waitlist for photo migrate\./);
  assert.doesNotMatch(confirmed, /we'll email you|We'll email you|hear when it opens|tell you when it opens/);
  const account = fs.readFileSync(path.join(ROOT, 'public/account.html'), 'utf8');
  assert.match(account, /btn-danger/);
  assert.match(account, /account-danger/);
});

test('browser waitlist code posts to /waitlist and never calls the RPC', () => {
  const adapterJs = fs.readFileSync(path.join(ROOT, 'public/js/auth-adapter.js'), 'utf8');
  assert.match(adapterJs, /post\('\/waitlist'/);
  assert.match(adapterJs, /post\('\/signup'/);
  assert.doesNotMatch(adapterJs, /rpc\/join_waitlist|supabase\.co|\/auth\/v1\/signup/);
  const authPage = fs.readFileSync(path.join(ROOT, 'public/js/auth-page.js'), 'utf8');
  const signinBlock = authPage.split("if (kind === 'signin')")[1].split("if (kind === 'signup')")[0];
  assert.doesNotMatch(signinBlock, /join_waitlist/);
  assert.match(signinBlock, /data-join-waitlist/);
  const confirmedJs = fs.readFileSync(path.join(ROOT, 'public/js/waitlist-page.js'), 'utf8');
  assert.match(confirmedJs, /waitlistStatus/);
  assert.doesNotMatch(confirmedJs, /searchParams.*state|get\('state'\)/);
});

test('account deletion stays honest when the back end is missing', async () => {
  const account = require('../src/account');
  const missing = await account.deleteAccount({ accessToken: 'tok', confirm: 'DELETE' });
  assert.equal(missing.ok, false);
  assert.equal(missing.unavailable, true);
});

function cookieValue(headers, name) {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  for (const cookie of list) {
    const match = String(cookie).match(new RegExp(`(?:^|,\\s*)?${name}=([^;]+)`));
    if (match) return match[1];
  }
  return '';
}

test('state-changing posts reject bad origins and missing CSRF, and waitlist state stays per user', async () => {
  const authApi = require('../src/api/auth');
  const waitlistApi = require('../src/waitlist');
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_ANON_KEY,
    base: process.env.APP_BASE_URL,
    billing: process.env.BILLING_ENABLED,
  };
  process.env.SUPABASE_URL = 'https://project.example';
  process.env.SUPABASE_ANON_KEY = 'sb_publishable_test';
  process.env.APP_BASE_URL = 'http://127.0.0.1:8793';
  process.env.BILLING_ENABLED = '0';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '8793';
  waitlistApi.resetJoinsForTests();

  const users = {
    'token-a': { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.com' },
    'token-b': { id: '22222222-2222-4222-8222-222222222222', email: 'b@example.com' },
  };
  const mockFetch = async (url, options = {}) => {
    const href = String(url);
    const auth = String(options.headers?.Authorization || options.headers?.authorization || '');
    const token = auth.replace(/^Bearer\s+/i, '');
    if (href.includes('/auth/v1/user')) {
      const user = users[token];
      return new Response(JSON.stringify(user || {}), { status: user ? 200 : 401 });
    }
    if (href.includes('/rest/v1/waitlist')) {
      return new Response('[]', { status: 200 });
    }
    if (href.includes('/rest/v1/rpc/join_waitlist')) {
      return new Response(null, { status: 204 });
    }
    return new Response('{}', { status: 200 });
  };
  authApi.setFetchForTests(mockFetch);
  waitlistApi.setFetchForTests(mockFetch);

  const listening = startServer();
  await new Promise((resolve) => listening.once('listening', resolve));
  try {
    const home = await request(8793, '/');
    const csrf = cookieValue(home.headers, 'pm_csrf');
    assert.ok(csrf);
    assert.match(home.body, /name="csrf-token"/);
    const setCookie = [].concat(home.headers['set-cookie'] || []).join('\n');
    assert.match(setCookie, /pm_csrf=.*HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);

    const evil = await request(8793, '/account/delete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        cookie: `pm_csrf=${csrf}; pm_at=token-a`,
        'x-csrf-token': csrf,
      },
      body: '{"confirm":"DELETE"}',
    });
    assert.equal(evil.status, 403);

    const missingCsrf = await request(8793, '/account/delete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8793',
        cookie: `pm_csrf=${csrf}; pm_at=token-a`,
      },
      body: '{"confirm":"DELETE"}',
    });
    assert.equal(missingCsrf.status, 403);

    const accountApi = require('../src/account');
    const previousDelete = process.env.ACCOUNT_DELETE_URL;
    process.env.ACCOUNT_DELETE_URL = 'https://delete.example/account';
    let deleteCalls = 0;
    accountApi.setFetchForTests(async () => {
      deleteCalls += 1;
      return new Response(null, { status: 204 });
    });
    const evilDelete = await request(8793, '/account/delete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        cookie: `pm_csrf=${csrf}; pm_at=token-a`,
        'x-csrf-token': csrf,
      },
      body: '{"confirm":"DELETE"}',
    });
    assert.equal(evilDelete.status, 403);
    const wrongCsrf = await request(8793, '/account/delete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8793',
        cookie: `pm_csrf=${csrf}; pm_at=token-a`,
        'x-csrf-token': 'wrong-token-value-1234567890',
      },
      body: '{"confirm":"DELETE"}',
    });
    assert.equal(wrongCsrf.status, 403);
    assert.equal(deleteCalls, 0);
    accountApi.setFetchForTests(null);
    if (previousDelete === undefined) delete process.env.ACCOUNT_DELETE_URL; else process.env.ACCOUNT_DELETE_URL = previousDelete;

    const valid = await request(8793, '/account/delete', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8793',
        cookie: `pm_csrf=${csrf}; pm_at=token-a`,
        'x-csrf-token': csrf,
      },
      body: '{"confirm":"  DELETE  "}',
    });
    assert.equal(valid.status, 503);
    assert.match(valid.body, /isn't available yet/);

    const first = await request(8793, '/waitlist', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8793',
        cookie: `pm_csrf=${csrf}; pm_at=token-a; pm_wl_photo_migrate=1`,
        'x-csrf-token': csrf,
      },
      body: '{}',
    });
    assert.equal(first.status, 200);
    assert.equal(JSON.parse(first.body).already, false);

    const firstAgain = await request(8793, '/waitlist', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8793',
        cookie: `pm_csrf=${csrf}; pm_at=token-a`,
        'x-csrf-token': csrf,
      },
      body: '{}',
    });
    assert.equal(JSON.parse(firstAgain.body).already, true);
    assert.equal(JSON.parse(firstAgain.body).ok, true);

    const second = await request(8793, '/waitlist', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8793',
        cookie: `pm_csrf=${csrf}; pm_at=token-b; pm_wl_photo_migrate=1`,
        'x-csrf-token': csrf,
      },
      body: '{}',
    });
    assert.equal(second.status, 200);
    assert.equal(JSON.parse(second.body).already, false);

    const dash = await request(8793, '/dashboard.html');
    assert.equal(dash.status, 302);
    const billingOff = await request(8793, '/api/billing/checkout', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:8793', 'content-type': 'application/json', cookie: `pm_csrf=${csrf}`, 'x-csrf-token': csrf },
      body: '{}',
    });
    assert.equal(billingOff.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    authApi.setFetchForTests(null);
    waitlistApi.setFetchForTests(null);
    waitlistApi.resetJoinsForTests();
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previous.key;
    if (previous.base === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previous.base;
    if (previous.billing === undefined) delete process.env.BILLING_ENABLED; else process.env.BILLING_ENABLED = previous.billing;
  }
});

test('signup requires the 16+ checkbox and email confirm uses token_hash verify', async () => {
  const authApi = require('../src/api/auth');
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_ANON_KEY,
    base: process.env.APP_BASE_URL,
  };
  process.env.SUPABASE_URL = 'https://project.example';
  process.env.SUPABASE_ANON_KEY = 'sb_publishable_test';
  process.env.APP_BASE_URL = 'http://127.0.0.1:8794';
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '8794';

  const calls = [];
  authApi.setFetchForTests(async (url, options = {}) => {
    const href = String(url);
    calls.push({ href, body: options.body ? JSON.parse(options.body) : null });
    if (href.includes('/auth/v1/signup')) {
      return new Response(JSON.stringify({ user: { id: '11111111-1111-4111-8111-111111111111', email: 'pat@example.com' } }), { status: 200 });
    }
    if (href.includes('/auth/v1/verify')) {
      return new Response(JSON.stringify({
        access_token: 'confirm-token',
        refresh_token: 'refresh-token',
        expires_in: 3600,
        user: { id: '11111111-1111-4111-8111-111111111111', email: 'pat@example.com' },
      }), { status: 200 });
    }
    if (href.includes('/auth/v1/user') && String(options.method || 'GET').toUpperCase() === 'PUT') {
      return new Response(JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', email: 'pat@example.com' }), { status: 200 });
    }
    if (href.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', email: 'pat@example.com' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  });

  const listening = startServer();
  await new Promise((resolve) => listening.once('listening', resolve));
  try {
    const home = await request(8794, '/signup');
    const csrf = cookieValue(home.headers, 'pm_csrf');
    const denied = await request(8794, '/signup', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8794',
        cookie: `pm_csrf=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: JSON.stringify({ email: 'pat@example.com', password: 'abcdefghij1' }),
    });
    assert.equal(denied.status, 400);
    assert.match(denied.body, /16 or older/);

    const allowed = await request(8794, '/signup', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8794',
        cookie: `pm_csrf=${csrf}`,
        'x-csrf-token': csrf,
      },
      body: JSON.stringify({ email: 'pat@example.com', password: 'abcdefghij1', ageConfirmed: true }),
    });
    assert.equal(allowed.status, 200);
    assert.ok(calls.some((call) => call.href.includes('/auth/v1/signup') && call.href.includes('auth%2Fconfirm')));

    const confirm = await request(8794, '/auth/confirm?token_hash=abcdefghijklmnop&type=signup');
    assert.equal(confirm.status, 200);
    assert.match(confirm.body, /Email confirmed/);
    assert.doesNotMatch(confirm.body, /Confirmation failed/);
    assert.match([].concat(confirm.headers['set-cookie'] || []).join('\n'), /pm_at=confirm-token/);

    const badConfirm = await request(8794, '/auth/confirm?token_hash=short&type=signup');
    assert.equal(badConfirm.status, 400);
    assert.match(badConfirm.body, /Confirmation failed/);
    assert.doesNotMatch(badConfirm.body, /Email confirmed/);
    assert.ok(calls.some((call) => call.href.includes('/auth/v1/verify') && call.body && call.body.token_hash === 'abcdefghijklmnop' && call.body.type === 'signup'));

    const recovery = await request(8794, '/auth/confirm?token_hash=abcdefghijklmnop&type=recovery');
    assert.equal(recovery.status, 302);
    assert.equal(recovery.headers.location, '/reset-password');
    const recoveryCookie = cookieValue(recovery.headers, 'pm_at');
    const recoveryCsrf = cookieValue(recovery.headers, 'pm_csrf') || csrf;
    const reset = await request(8794, '/api/auth/reset', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:8794',
        cookie: `pm_csrf=${recoveryCsrf}; pm_at=${recoveryCookie}`,
        'x-csrf-token': recoveryCsrf,
      },
      body: JSON.stringify({ password: 'abcdefghij1' }),
    });
    assert.equal(reset.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    authApi.setFetchForTests(null);
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = previous.key;
    if (previous.base === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previous.base;
  }
});

function chromeBinary() {
  for (const candidate of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    try {
      require('node:child_process').execFileSync('which', [candidate], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Try the next installed browser.
    }
  }
  return null;
}

test('home and sign-up do not scroll sideways at 390px', async () => {
  const { spawn } = require('node:child_process');
  const os = require('node:os');
  const chrome = chromeBinary();
  assert.ok(chrome, 'Chrome is required for the 390px overflow check');
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '8796';
  const listening = startServer();
  await new Promise((resolve) => listening.once('listening', resolve));
  const debugPort = 9400 + Math.floor(Math.random() * 200);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-overflow-'));
  const browser = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userData}`,
    'about:blank',
  ], { stdio: 'ignore' });
  try {
    let tabs;
    for (let i = 0; i < 50; i += 1) {
      try {
        tabs = await new Promise((resolve, reject) => {
          http.get(`http://127.0.0.1:${debugPort}/json`, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
          }).on('error', reject);
        });
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    assert.ok(tabs, 'Chrome debugging endpoint should start');
    const page = tabs.find((tab) => tab.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });
    let nextId = 0;
    const pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) pending.get(message.id)(message);
    });
    const send = (method, params = {}) => {
      const id = ++nextId;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve) => pending.set(id, resolve));
    };
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    for (const width of [360, 390, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: width === 390 ? 844 : 900,
        deviceScaleFactor: 1,
        mobile: width <= 390,
      });
    for (const route of ['/', '/signup']) {
      await send('Page.navigate', { url: `http://127.0.0.1:8796${route}` });
      await new Promise((resolve) => setTimeout(resolve, 500));
      const evaluated = await send('Runtime.evaluate', {
        expression: '({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })',
        returnByValue: true,
      });
      const metrics = evaluated.result.result.value;
      assert.ok(metrics.clientWidth <= width, `${route} clientWidth ${metrics.clientWidth} should stay within ${width}px`);
      assert.ok(metrics.scrollWidth <= metrics.clientWidth, `${route} at ${width}px scrollWidth ${metrics.scrollWidth} exceeds ${metrics.clientWidth}`);
    }
    }
    ws.close();
  } finally {
    browser.kill();
    await new Promise((resolve) => server.close(resolve));
  }
});

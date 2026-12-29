const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson, readJson } = require('./lib/http');
const { run: runWithSession } = require('./lib/context');
const { createAuth } = require('./api/auth');
const api = require('./api/routes');
const { joinWaitlist, lookupWaitlist, rememberJoin, rememberedJoin, joinStateFor } = require('./waitlist');
const { deleteAccount } = require('./account');
const adapter = require('./auth/adapter');
const auth = createAuth();
const { createRateLimiter, clientIp } = require('./api/auth');
const waitlistIpLimit = createRateLimiter();
const waitlistUserLimit = createRateLimiter();
function clientIpSafe(req) { return clientIp(req); }
const CLEAR_WAITLIST_COOKIE = 'pm_wl_photo_migrate=; Path=/; SameSite=Lax; Secure; Max-Age=0';
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const PAGE_ROUTES = {
  '/': 'index.html',
  '/signin': 'signin.html',
  '/signup': 'signup.html',
  '/forgot-password': 'forgot-password.html',
  '/reset-password': 'reset-password.html',
  '/check-email': 'check-email.html',
  '/verify-email': 'verify-email.html',
  '/waitlist/confirmed': 'waitlist-confirmed.html',
  '/account': 'account.html',
  '/privacy': 'privacy.html',
  '/terms': 'terms.html',
  '/contact': 'contact.html',
  '/privacy.html': 'privacy.html',
  '/terms.html': 'terms.html',
  '/auth.html': 'auth.html',
  '/setup.html': 'setup.html',
};

const CSP = "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'";

function safePublicFile(requested) {
  const cleaned = String(requested || '').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0')) return null;
  const file = path.normalize(path.join(PUBLIC, cleaned));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) return null;
  return file;
}

function billingEnabled() {
  return process.env.BILLING_ENABLED === '1';
}

function sendFile(res, file, extras = {}) {
  return fs.promises.readFile(file).then((body) => {
    let payload = body;
    if (path.extname(file) === '.html') {
      let html = body.toString('utf8');
      if (extras.csrfToken && !html.includes('name="csrf-token"')) {
        html = html.replace(/<head>/i, `<head>\n  <meta name="csrf-token" content="${extras.csrfToken}">`);
      }
      if (extras.billingHtml) {
        html = html.replace('<!-- billing-slot -->', extras.billingHtml);
        html = html.replace('<!-- billing-nav -->', extras.billingNav || '');
        html = html.replace('<!-- billing-script -->', '<script src="/js/dashboard-billing.js" defer></script>');
      }
      payload = Buffer.from(html);
    }
    if (extras.clearWaitlistCookie) {
      const prev = res.getHeader('Set-Cookie');
      const list = prev ? (Array.isArray(prev) ? prev.slice() : [String(prev)]) : [];
      list.push(CLEAR_WAITLIST_COOKIE);
      res.setHeader('Set-Cookie', list);
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'content-security-policy': CSP,
      'cache-control': 'no-cache',
    });
    res.end(payload);
  });
}

function redirect(res, location) {
  res.writeHead(302, { location, 'cache-control': 'no-store' });
  res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const session = {};
    await runWithSession(session, async () => {
      if (url.pathname.startsWith('/api/billing') && process.env.BILLING_ENABLED !== '1') {
        return sendJson(res, 404, { error: 'Route not found.' });
      }

      const handled = await auth.beforeRoute(req, res, url, session, { send: sendJson });
      if (handled) return;

      if (
        url.pathname === '/app' ||
        url.pathname.startsWith('/app/') ||
        url.pathname === '/dashboard' ||
        url.pathname === '/dashboard.html' ||
        url.pathname === '/js/dashboard.js' ||
        url.pathname === '/js/dashboard-billing.js' ||
        url.pathname === '/dashboard-billing.html'
      ) {
        if (!session.user) return redirect(res, '/');
        return redirect(res, '/waitlist/confirmed?product=photo-migrate');
      }

      if (url.pathname === '/waitlist' && req.method === 'POST') {
        const input = await readJson(req);
        if (!auth.csrfOk(req, input.csrfToken)) {
          return sendJson(res, 403, { error: 'Refresh the page and try again.', code: 'CSRF' });
        }
        if (!session.user) return sendJson(res, 401, { error: 'Sign in to join the waitlist.', code: 'AUTH_REQUIRED' });
        const ipGate = waitlistIpLimit.consume(`ip:${clientIpSafe(req)}`, { limit: 5, windowMs: 15 * 60 * 1000 });
        const userGate = waitlistUserLimit.consume(`user:${session.user.id}`, { limit: 5, windowMs: 15 * 60 * 1000 });
        if (!ipGate.ok || !userGate.ok) {
          const retryAfter = Math.max(ipGate.retryAfter, userGate.retryAfter);
          return sendJson(res, 429, { error: 'Too many waitlist attempts. Try again later.' }, { 'Retry-After': String(retryAfter) });
        }
        const lookedUp = await lookupWaitlist({
          product: 'photo-migrate',
          email: session.user.email,
          accessToken: session.user.accessToken,
        });
        const already = lookedUp === true || rememberedJoin(session.user.id);
        const result = await joinWaitlist({
          product: 'photo-migrate',
          accessToken: session.user.accessToken,
        });
        if (!result.ok) {
          return sendJson(res, result.notOpen ? 503 : 502, { ok: false, error: result.error || "The waitlist isn't open yet." });
        }
        rememberJoin(session.user.id, already ? 'already' : 'new');
        return sendJson(res, 200, { ok: true, already });
      }

      if (url.pathname === '/waitlist/status' && req.method === 'GET') {
        if (!session.user) return sendJson(res, 401, { error: 'Sign in to see waitlist status.', code: 'AUTH_REQUIRED' });
        const lookedUp = await lookupWaitlist({
          product: 'photo-migrate',
          email: session.user.email,
          accessToken: session.user.accessToken,
        });
        const onList = lookedUp === true || rememberedJoin(session.user.id);
        const state = onList ? (joinStateFor(session.user.id) || 'already') : 'not-joined';
        return sendJson(res, 200, { ok: true, onList, already: state === 'already', state });
      }

      if (url.pathname === '/waitlist' && req.method === 'GET') {
        if (!session.user) return redirect(res, '/signin?product=photo-migrate&intent=waitlist');
        return redirect(res, '/waitlist/confirmed?product=photo-migrate');
      }

      if ((url.pathname === '/waitlist/confirmed' || url.pathname === '/account' || url.pathname === '/account.html') && !session.user) {
        return redirect(res, '/signin?product=photo-migrate&intent=waitlist');
      }

      if (url.pathname === '/account/delete' && req.method === 'POST') {
        const input = await readJson(req);
        if (!auth.csrfOk(req, input.csrfToken)) {
          return sendJson(res, 403, { error: 'Refresh the page and try again.', code: 'CSRF' });
        }
        if (!session.user) return sendJson(res, 401, { error: 'Sign in to delete your account.', code: 'AUTH_REQUIRED' });
        const confirm = String(input.confirm || '').trim();
        const password = String(input.password || '');
        if (confirm !== 'DELETE' && !password) {
          return sendJson(res, 400, { ok: false, error: 'Type DELETE or re-enter your password to confirm.' });
        }
        if (password) {
          try {
            const check = await adapter.signIn({ email: session.user.email, password });
            if (!check.ok) return sendJson(res, 401, { ok: false, error: 'Email or password is incorrect.' });
          } catch {
            return sendJson(res, 503, { ok: false, error: "Account deletion isn't available yet." });
          }
        }
        const result = await deleteAccount({
          accessToken: session.user.accessToken,
          password,
          confirm,
        });
        if (!result.ok) return sendJson(res, result.unavailable ? 503 : 400, { ok: false, error: result.error });
        auth.clearAuthCookies(res);
        return sendJson(res, 200, { ok: true });
      }

      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/billing/webhook' && req.method === 'POST') return await api.webhook(req, res);
        return await api.handle(req, res, url);
      }

      if (url.pathname === '/SETUP.md') {
        return sendFile(res, path.join(ROOT, 'SETUP.md'));
      }

      if (!billingEnabled() && (
        url.pathname === '/js/dashboard-billing.js' ||
        url.pathname === '/css/dashboard-billing.css' ||
        url.pathname === '/dashboard-billing.html'
      )) {
        return sendJson(res, 404, { error: 'Page not found.' });
      }

      const mapped = PAGE_ROUTES[url.pathname];
      const requested = mapped || url.pathname.replace(/^\//, '');
      const file = safePublicFile(requested);
      if (!file) return sendJson(res, 404, { error: 'Page not found.' });
      try {
        const csrfToken = auth.ensureCsrf(req, res);
        let billingHtml = '';
        let billingNav = '';
        if (billingEnabled() && (url.pathname === '/dashboard.html' || requested === 'dashboard.html')) {
          billingNav = await fs.promises.readFile(path.join(PUBLIC, 'dashboard-billing.html'), 'utf8');
          billingHtml = [
            '<section class="card" id="billing">',
            '<p class="eyebrow">Membership</p><h2>photo migrate Plus</h2><p>Support the project and get priority product support. Checkout opens securely on Stripe.</p>',
            '<ul class="checks"><li>Priority support queue</li><li>Help improve the migration tools</li><li>Subscription status managed through support</li></ul>',
            '<p id="subscription-status" class="muted">Checking plan status…</p><button class="primary-btn" id="checkout">Choose a plan</button><p id="billing-message" class="fine"></p>',
            '</section>',
          ].join('');
        }
        await sendFile(res, file, {
          csrfToken,
          billingHtml,
          billingNav,
          clearWaitlistCookie: url.pathname === '/waitlist/confirmed' || url.pathname === '/account',
        });
      } catch {
        sendJson(res, 404, { error: 'Page not found.' });
      }
    });
  } catch (error) {
    console.error('[request]', error.message);
    sendJson(res, error.status || 500, { error: error.status ? error.message : 'The server could not complete that request.' });
  }
});

function startServer() {
  const published = Boolean(process.env.CURSOR_APP_ID) || process.env.NODE_ENV === 'production';
  const host = process.env.HOST || (published ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || 8787);
  server.listen(port, host, () => console.log(`photo migrate listening at http://${host}:${port}`));
  return server;
}

if (require.main === module) startServer();

module.exports = { server, startServer };

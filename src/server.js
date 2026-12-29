const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson, readJson } = require('./lib/http');
const { run: runWithSession } = require('./lib/context');
const { createAuth } = require('./api/auth');
const api = require('./api/routes');
const { joinWaitlist } = require('./waitlist');
const { deleteAccount } = require('./account');
const adapter = require('./auth/adapter');
const auth = createAuth();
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
  '/dashboard.html': 'dashboard.html',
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

function sendFile(res, file) {
  return fs.promises.readFile(file).then((body) => {
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'content-security-policy': CSP,
      'cache-control': 'no-cache',
    });
    res.end(body);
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
      const handled = await auth.beforeRoute(req, res, url, session, { send: sendJson });
      if (handled) return;

      if (url.pathname === '/app' || url.pathname === '/app/') {
        if (!session.user) return redirect(res, '/signin?product=photo-migrate&intent=waitlist');
        return redirect(res, '/waitlist/confirmed?product=photo-migrate');
      }

      if (url.pathname === '/waitlist' && req.method === 'POST') {
        if (!session.user) return sendJson(res, 401, { error: 'Sign in to join the waitlist.', code: 'AUTH_REQUIRED' });
        const cookies = String(req.headers.cookie || '');
        const already = /(?:^|;\s*)pm_wl_photo_migrate=1(?:;|$)/.test(cookies);
        const result = await joinWaitlist({
          product: 'photo-migrate',
          accessToken: session.user.accessToken,
        });
        if (!result.ok) {
          return sendJson(res, result.notOpen ? 503 : 502, { ok: false, error: result.error || "The waitlist isn't open yet." });
        }
        return sendJson(res, 200, { ok: true, status: already ? 'already_on_list' : 'added' }, {
          'set-cookie': 'pm_wl_photo_migrate=1; Path=/; SameSite=Lax; Secure; Max-Age=31536000',
        });
      }

      if (url.pathname === '/waitlist' && req.method === 'GET') {
        if (!session.user) return redirect(res, '/signin?product=photo-migrate&intent=waitlist');
        return redirect(res, '/waitlist/confirmed?product=photo-migrate');
      }

      if ((url.pathname === '/waitlist/confirmed' || url.pathname === '/account' || url.pathname === '/account.html') && !session.user) {
        return redirect(res, '/signin?product=photo-migrate&intent=waitlist');
      }

      if (url.pathname === '/account/delete' && req.method === 'POST') {
        if (!session.user) return sendJson(res, 401, { error: 'Sign in to delete your account.', code: 'AUTH_REQUIRED' });
        const input = await readJson(req);
        const confirm = String(input.confirm || '');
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

      const mapped = PAGE_ROUTES[url.pathname];
      const requested = mapped || url.pathname.replace(/^\//, '');
      const file = safePublicFile(requested);
      if (!file) return sendJson(res, 404, { error: 'Page not found.' });
      try {
        await sendFile(res, file);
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

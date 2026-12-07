const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { loadEnv } = require('./lib/config');
loadEnv();

const { sendJson } = require('./lib/http');
const { run: runWithSession } = require('./lib/context');
const { createAuth } = require('./api/auth');
const api = require('./api/routes');
const auth = createAuth();
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8' };
const allow = new Set(['index.html','dashboard.html','auth.html','privacy.html','terms.html','setup.html','SETUP.md','css/app.css','css/auth.css','css/landing.css','js/auth-ui.js','js/dashboard.js','js/landing.js']);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const session = {};
    await runWithSession(session, async () => {
      const handled = await auth.beforeRoute(req, res, url, session, { send: sendJson });
      if (handled) return;

      if (url.pathname === '/signin' || url.pathname === '/signup') {
        const target = new URL('/auth.html', process.env.APP_BASE_URL || `http://${req.headers.host || '127.0.0.1'}`);
        target.searchParams.set('mode', url.pathname.slice(1));
        for (const [key, value] of url.searchParams) if (key !== 'mode') target.searchParams.set(key, value);
        res.writeHead(302, { location: `${target.pathname}${target.search}`, 'cache-control': 'no-store' });
        res.end();
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/billing/webhook' && req.method === 'POST') return await api.webhook(req, res);
        return await api.handle(req, res, url);
      }

      const requested = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\//, '');
      if (!allow.has(requested)) return sendJson(res, 404, { error: 'Page not found.' });
      const file = requested === 'SETUP.md' ? path.join(ROOT, requested) : path.join(PUBLIC, requested);
      const body = await fs.promises.readFile(file);
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'strict-origin-when-cross-origin',
        'content-security-policy': "default-src 'self'; connect-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'",
        'cache-control': 'no-cache'
      });
      res.end(body);
    });
  } catch (error) {
    console.error('[request]', error.message);
    sendJson(res, error.status || 500, { error: error.status ? error.message : 'The server could not complete that request.' });
  }
});

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8787);
function startServer() {
  server.listen(port, host, () => console.log(`Photo Migrate listening at http://${host}:${port}`));
  return server;
}

if (require.main === module) startServer();

module.exports = { server, startServer };

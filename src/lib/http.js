async function readBody(req, maxBytes = 20_000) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > maxBytes) { const error = new Error('Request body is too large.'); error.status = 413; throw error; } chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function readJson(req, maxBytes) {
  const raw = await readBody(req, maxBytes);
  try { return JSON.parse(raw.toString('utf8') || '{}'); } catch { const error = new Error('Invalid JSON request body.'); error.status = 400; throw error; }
}
function sendJson(res, status, value, headers = {}) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(value)); }
function cookies(req) { return Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim()).filter(Boolean).map(s => { const i=s.indexOf('='); return [decodeURIComponent(s.slice(0,i)),decodeURIComponent(s.slice(i+1))]; })); }
function cookie(name, value, { secure = false, clear = false } = {}) { return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}${clear ? '; Max-Age=0' : '; Max-Age=604800'}`; }
function checkOrigin(req) { const origin = req.headers.origin; if (!origin) return true; try { return new URL(origin).host === req.headers.host; } catch { return false; } }
module.exports = { readBody, readJson, sendJson, cookies, cookie, checkOrigin };

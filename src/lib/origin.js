'use strict';

function appOrigin() {
  try {
    return new URL(String(process.env.APP_BASE_URL || 'http://127.0.0.1:8787')).origin;
  } catch {
    return 'http://127.0.0.1:8787';
  }
}

function isDev() {
  return process.env.NODE_ENV !== 'production' && !process.env.CURSOR_APP_ID;
}

function parseOrigin(value) {
  try {
    return new URL(String(value || '')).origin;
  } catch {
    return '';
  }
}

function isLocalOrigin(origin) {
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

function requestOrigin(req) {
  const origin = String(req.headers.origin || '').trim();
  if (origin) return parseOrigin(origin);
  const referer = String(req.headers.referer || req.headers.referrer || '').trim();
  if (referer) return parseOrigin(referer);
  return '';
}

function originAllowed(req) {
  const got = requestOrigin(req);
  if (!got) return false;
  if (got === appOrigin()) return true;
  if (isDev() && isLocalOrigin(got)) return true;
  return false;
}

function isStateChanging(method) {
  return !['GET', 'HEAD', 'OPTIONS'].includes(String(method || 'GET').toUpperCase());
}

module.exports = { appOrigin, originAllowed, isStateChanging, isDev };

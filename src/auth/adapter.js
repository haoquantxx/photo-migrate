'use strict';

/**
 * Shared-account adapter. Talks to Supabase Auth REST with fetch.
 * Config comes only from SUPABASE_URL, SUPABASE_ANON_KEY, and APP_BASE_URL.
 */

let fetchOverride = null;

function setFetchForTests(fn) {
  fetchOverride = typeof fn === 'function' ? fn : null;
}

function getFetch() {
  return fetchOverride || global.fetch;
}

function config() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = String(process.env.SUPABASE_ANON_KEY || '').trim();
  const appBaseUrl = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  return { url, anonKey, appBaseUrl, configured: Boolean(url && anonKey) };
}

function headers(anonKey, accessToken) {
  const out = { apikey: anonKey, 'Content-Type': 'application/json' };
  if (accessToken) out.Authorization = `Bearer ${accessToken}`;
  else if (anonKey.split('.').length === 3) out.Authorization = `Bearer ${anonKey}`;
  return out;
}

async function authFetch(pathname, { method = 'POST', body, accessToken } = {}) {
  const { url, anonKey, configured } = config();
  if (!configured) {
    const error = new Error("Sign-in isn't open yet.");
    error.status = 503;
    error.code = 'AUTH_NOT_CONFIGURED';
    throw error;
  }
  const response = await getFetch()(`${url}/auth/v1/${pathname.replace(/^\/+/, '')}`, {
    method,
    headers: headers(anonKey, accessToken),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  return { ok: response.ok, status: response.status, data };
}

function publicUser(payload) {
  const email = payload?.user?.email || payload?.email || '';
  return email ? { email: String(email).toLowerCase() } : null;
}

async function signUp({ email, password }) {
  const { appBaseUrl } = config();
  const redirectTo = `${appBaseUrl || ''}/verify-email`;
  const result = await authFetch(`signup?redirect_to=${encodeURIComponent(redirectTo)}`, {
    body: { email, password },
  });
  return result;
}

async function signIn({ email, password }) {
  return authFetch('token?grant_type=password', { body: { email, password } });
}

async function signOut(accessToken) {
  if (!accessToken) return { ok: true, status: 200, data: {} };
  return authFetch('logout?scope=local', { accessToken, body: {} });
}

async function getUser(accessToken) {
  if (!accessToken) return null;
  const result = await authFetch('user', { method: 'GET', accessToken });
  if (!result.ok) return null;
  return publicUser(result.data);
}

function onAuthChange(_cb) {
  // Server adapter is request-scoped; the browser adapter owns listeners.
  return function unsubscribe() {};
}

module.exports = {
  config,
  signUp,
  signIn,
  signOut,
  getUser,
  onAuthChange,
  setFetchForTests,
  publicUser,
};

'use strict';

const PRODUCT = 'photo-migrate';
const joinedUsers = new Set();
const joinStates = new Map();

let fetchOverride = null;

function rememberJoin(userId, state) {
  if (!userId) return;
  joinedUsers.add(String(userId));
  if (state) joinStates.set(String(userId), state);
}

function joinStateFor(userId) {
  return joinStates.get(String(userId || '')) || null;
}

function rememberedJoin(userId) {
  return Boolean(userId) && joinedUsers.has(String(userId));
}

function resetJoinsForTests() {
  joinedUsers.clear();
  joinStates.clear();
}

function setFetchForTests(fn) {
  fetchOverride = typeof fn === 'function' ? fn : null;
}

function getFetch() {
  return fetchOverride || global.fetch;
}

function config() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = String(process.env.SUPABASE_ANON_KEY || '').trim();
  return { url, anonKey, configured: Boolean(url && anonKey) };
}

/**
 * Look up whether this signed-in user is already on the waitlist.
 * Uses the user's JWT. Returns true, false, or null when the lookup is unavailable.
 */
async function lookupWaitlist({ product, email, accessToken }) {
  const { url, anonKey, configured } = config();
  if (!configured || !accessToken || !email) return null;
  const slug = encodeURIComponent(String(product || PRODUCT));
  const normalized = encodeURIComponent(String(email || '').trim().toLowerCase());
  try {
    const response = await getFetch()(`${url}/rest/v1/waitlist?email=eq.${normalized}&product=eq.${slug}&select=id`, {
      method: 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return null;
  }
}

/**
 * Call the shared join_waitlist(p_product) RPC as the signed-in user.
 * The account email is taken from the session on the back end. Never fake success.
 */
async function joinWaitlist({ product, accessToken }) {
  const { url, anonKey, configured } = config();
  if (!configured || !accessToken) {
    return { ok: false, notOpen: true, error: "The waitlist isn't open yet." };
  }
  const slug = String(product || PRODUCT);
  try {
    const response = await getFetch()(`${url}/rest/v1/rpc/join_waitlist`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ p_product: slug }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return { ok: true, notOpen: false };
    if (response.status === 404 || response.status === 501) {
      return { ok: false, notOpen: true, error: "The waitlist isn't open yet." };
    }
    const text = await response.text();
    if (/join_waitlist|Could not find the function|PGRST202/i.test(text)) {
      return { ok: false, notOpen: true, error: "The waitlist isn't open yet." };
    }
    return { ok: false, notOpen: false, error: "The waitlist isn't open yet." };
  } catch {
    return { ok: false, notOpen: true, error: "The waitlist isn't open yet." };
  }
}

module.exports = {
  joinWaitlist,
  lookupWaitlist,
  rememberJoin,
  rememberedJoin,
  joinStateFor,
  resetJoinsForTests,
  setFetchForTests,
  PRODUCT,
};

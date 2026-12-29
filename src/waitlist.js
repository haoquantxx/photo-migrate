'use strict';

const PRODUCT = 'photo-migrate';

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
  return { url, anonKey, configured: Boolean(url && anonKey) };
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

module.exports = { joinWaitlist, setFetchForTests, PRODUCT };

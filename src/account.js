'use strict';

let fetchOverride = null;

function setFetchForTests(fn) {
  fetchOverride = typeof fn === 'function' ? fn : null;
}

function getFetch() {
  return fetchOverride || global.fetch;
}

/**
 * Forward account deletion to the shared back end when that endpoint exists.
 * Never reports success unless the back end accepts the delete.
 */
async function deleteAccount({ accessToken, password, confirm }) {
  if (String(confirm || '') !== 'DELETE' && !password) {
    return { ok: false, error: 'Type DELETE or re-enter your password to confirm.' };
  }
  const endpoint = String(process.env.ACCOUNT_DELETE_URL || '').trim();
  if (!endpoint || !accessToken) {
    return { ok: false, unavailable: true, error: "Account deletion isn't available yet." };
  }
  try {
    const response = await getFetch()(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ confirm: confirm || '', password: password || '' }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return { ok: true };
    return { ok: false, unavailable: response.status === 404, error: "Account deletion isn't available yet." };
  } catch {
    return { ok: false, unavailable: true, error: "Account deletion isn't available yet." };
  }
}

module.exports = { deleteAccount, setFetchForTests };

(() => {
  const listeners = new Set();
  let csrfToken = '';
  let currentUser = null;
  let configured = false;

  function notify() {
    listeners.forEach((cb) => {
      try { cb(currentUser); } catch { /* ignore listener errors */ }
    });
  }

  async function readJson(response) {
    const text = await response.text();
    try { return text ? JSON.parse(text) : {}; } catch { return {}; }
  }

  async function refreshSession() {
    const response = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
    const data = await readJson(response);
    configured = Boolean(data.configured);
    const embedded = document.querySelector('meta[name="csrf-token"]');
    csrfToken = data.csrfToken || (embedded && embedded.content) || csrfToken;
    currentUser = data.user && data.user.email ? { email: data.user.email } : null;
    notify();
    return { configured, user: currentUser, csrfToken };
  }

  async function post(path, body) {
    if (!csrfToken) await refreshSession();
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify(body || {}),
    });
    const data = await readJson(response);
    if (data.csrfToken) csrfToken = data.csrfToken;
    return { ok: response.ok, status: response.status, data, retryAfter: response.headers.get('Retry-After') };
  }

  async function signUp({ email, password, ageConfirmed }) {
    const result = await post('/signup', { email, password, ageConfirmed: ageConfirmed === true });
    if (result.ok && result.data.user) {
      currentUser = { email: result.data.user.email };
      notify();
    }
    return result;
  }

  async function signIn({ email, password }) {
    const result = await post('/api/auth/signin', { email, password });
    if (result.ok && result.data.user) {
      currentUser = { email: result.data.user.email };
      notify();
    }
    return result;
  }

  async function signOut() {
    const result = await post('/api/auth/signout', {});
    currentUser = null;
    notify();
    return result;
  }

  async function getUser() {
    await refreshSession();
    return currentUser;
  }

  function onAuthChange(cb) {
    if (typeof cb === 'function') listeners.add(cb);
    return function unsubscribe() { listeners.delete(cb); };
  }

  async function waitlistStatus() {
    const response = await fetch('/waitlist/status', { credentials: 'same-origin', cache: 'no-store' });
    const data = await readJson(response);
    return { ok: response.ok, status: response.status, data };
  }

  async function join_waitlist(productSlug) {
    const session = await refreshSession();
    if (!session.user) return { ok: false, status: 401, data: { error: 'Sign in to join the waitlist.' } };
    // Browser posts to this site. The Node server calls join_waitlist(p_product). There is no POST /api/waitlist.
    return post('/waitlist', { product: productSlug || 'photo-migrate' });
  }

  async function deleteAccount(body) {
    return post('/account/delete', body || {});
  }

  window.join_waitlist = join_waitlist;
  window.PhotoMigrateAuth = {
    signUp,
    signIn,
    signOut,
    getUser,
    onAuthChange,
    refreshSession,
    join_waitlist,
    waitlistStatus,
    deleteAccount,
    forgotPassword: (email) => post('/api/auth/forgot', { email }),
    resetPassword: (password) => post('/api/auth/reset', { password }),
    get configured() { return configured; },
    get csrfToken() { return csrfToken; },
  };
})();

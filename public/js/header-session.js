(() => {
  async function boot() {
    const auth = window.PhotoMigrateAuth;
    if (!auth) return;
    let session;
    try {
      session = await auth.refreshSession();
    } catch {
      session = { user: null };
    }
    const signedIn = Boolean(session && session.user);
    document.querySelectorAll('[data-guest-only]').forEach((el) => {
      el.hidden = signedIn;
    });
    document.querySelectorAll('[data-user-only]').forEach((el) => {
      el.hidden = !signedIn;
    });
  }

  document.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-header-sign-out]');
    if (!btn) return;
    if (window.PhotoMigrateAuth) await window.PhotoMigrateAuth.signOut();
    window.location.assign('/');
  });

  boot();
})();

(() => {
  function show(selector, on) {
    const el = document.querySelector(selector);
    if (el) el.hidden = !on;
  }

  async function boot() {
    const auth = window.PhotoMigrateAuth;
    if (!auth) {
      window.location.replace('/signin?product=photo-migrate&intent=waitlist');
      return;
    }
    const session = await auth.refreshSession();
    if (!session.user) {
      window.location.replace('/signin?product=photo-migrate&intent=waitlist');
      return;
    }
    document.querySelectorAll('[data-waitlist-email]').forEach((el) => {
      el.textContent = session.user.email;
    });
    try {
      document.cookie = 'pm_wl_photo_migrate=; Path=/; Max-Age=0';
      localStorage.removeItem('pm_wl_photo_migrate');
      sessionStorage.removeItem('pm_wl_photo_migrate');
    } catch { /* ignore leftover client flags */ }

    // Confirmed state comes from the server for this user. Ignore ?state=.
    const result = auth.waitlistStatus ? await auth.waitlistStatus() : { ok: false };
    const state = result.ok && result.data ? result.data.state : 'not-open';
    show('[data-wl-new]', state === 'new');
    show('[data-wl-already]', state === 'already');
    show('[data-wl-join]', state === 'not-joined');
    show('[data-wl-closed]', state === 'not-open' || !result.ok);
  }

  document.querySelectorAll('[data-sign-out]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (window.PhotoMigrateAuth) await window.PhotoMigrateAuth.signOut();
      window.location.assign('/');
    });
  });

  const joinBtn = document.querySelector('[data-join-waitlist]');
  if (joinBtn) {
    joinBtn.addEventListener('click', async () => {
      joinBtn.disabled = true;
      if (window.join_waitlist) await window.join_waitlist('photo-migrate');
      window.location.reload();
    });
  }

  boot();
})();

(() => {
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
    const result = window.join_waitlist ? await window.join_waitlist('photo-migrate') : { ok: false };
    let state = 'not-open';
    if (result.ok && result.data && result.data.status === 'already_on_list') state = 'already-on-list';
    else if (result.ok) state = 'new';
    const show = (selector, on) => {
      const el = document.querySelector(selector);
      if (el) el.hidden = !on;
    };
    show('[data-wl-new]', state === 'new');
    show('[data-wl-already]', state === 'already-on-list');
    show('[data-wl-closed]', state === 'not-open');
  }

  document.querySelectorAll('[data-sign-out]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (window.PhotoMigrateAuth) await window.PhotoMigrateAuth.signOut();
      window.location.assign('/');
    });
  });

  boot();
})();

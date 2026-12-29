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
    const email = document.querySelector('[data-account-email]');
    if (email) email.textContent = session.user.email;
  }

  document.querySelectorAll('[data-sign-out]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (window.PhotoMigrateAuth) await window.PhotoMigrateAuth.signOut();
      window.location.assign('/');
    });
  });

  const form = document.querySelector('[data-delete-form]');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const alertBox = document.querySelector('[data-delete-alert]');
      const confirm = form.querySelector('[name="confirm"]').value.trim();
      const password = form.querySelector('[name="password"]').value;
      if (alertBox) { alertBox.hidden = true; alertBox.textContent = ''; }
      if (confirm !== 'DELETE' && !password) {
        if (alertBox) {
          alertBox.hidden = false;
          alertBox.textContent = 'Type DELETE or re-enter your password to confirm.';
        }
        return;
      }
      const result = await window.PhotoMigrateAuth.deleteAccount({ confirm, password });
      if (!result.ok) {
        if (alertBox) {
          alertBox.hidden = false;
          alertBox.textContent = (result.data && result.data.error) || "Account deletion isn't available yet.";
        }
        return;
      }
      await window.PhotoMigrateAuth.signOut();
      window.location.assign('/');
    });
  }

  boot();
})();

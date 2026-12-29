(() => {
  const CLOSED = "Sign-in isn't open yet.";
  const GENERIC_SIGNIN = 'Email or password is incorrect.';

  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-pw-toggle]');
    if (!toggle) return;
    const input = document.getElementById(toggle.getAttribute('data-pw-toggle'));
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    toggle.setAttribute('aria-pressed', showing ? 'false' : 'true');
    toggle.textContent = showing ? 'Show' : 'Hide';
  });

  function passwordRules(pw) {
    return {
      len: pw.length >= 10,
      letter: /[A-Za-z]/.test(pw),
      num: /[0-9]/.test(pw),
    };
  }

  function updatePwRules(form, showErrors) {
    const input = form.querySelector('[data-live-pw]');
    if (!input) return true;
    const rules = passwordRules(input.value);
    form.querySelectorAll('[data-pw-rule]').forEach((li) => {
      const key = li.getAttribute('data-pw-rule');
      const met = !!rules[key];
      if (!input.value && !showErrors) li.removeAttribute('data-met');
      else li.setAttribute('data-met', met ? 'true' : 'false');
      const mark = li.querySelector('[data-rule-icon]');
      if (mark) mark.textContent = met ? '✓' : (input.value || showErrors ? '✕' : '•');
    });
    return rules.len && rules.letter && rules.num;
  }

  document.querySelectorAll('[data-live-pw]').forEach((input) => {
    input.addEventListener('input', () => updatePwRules(input.form, false));
  });

  function showAlert(el, message) {
    if (!el) return;
    el.hidden = !message;
    el.textContent = message || '';
  }

  function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
  }

  async function boot() {
    const auth = window.PhotoMigrateAuth;
    if (!auth) return;
    let session;
    try {
      session = await auth.refreshSession();
    } catch {
      session = { configured: false, user: null };
    }
    const closed = document.querySelector('[data-auth-closed]');
    if (closed && !session.configured) {
      closed.hidden = false;
      closed.textContent = CLOSED;
      document.querySelectorAll('form[data-auth-form] button[type="submit"]').forEach((btn) => {
        btn.disabled = true;
      });
    }
    if (session.user && (document.querySelector('[data-auth-form="signin"]') || document.querySelector('[data-auth-form="signup"]'))) {
      window.location.replace('/waitlist/confirmed?product=photo-migrate');
      return;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('intent') === 'waitlist') {
      const plain = document.querySelector('[data-signup-plain]');
      const waitlist = document.querySelector('[data-signup-waitlist]');
      if (plain) plain.hidden = true;
      if (waitlist) waitlist.hidden = false;
    }
    if (document.querySelector('[data-check-body]') && params.get('flow') === 'reset') {
      document.querySelector('[data-check-body]').textContent = 'Password reset email is not set up yet.';
    }
    if (document.querySelector('[data-verify-expired]') && (params.get('error') === 'link' || params.get('state') === 'expired-link')) {
      document.querySelector('[data-verify-ok]').hidden = true;
      document.querySelector('[data-verify-expired]').hidden = false;
    }
    if (document.querySelector('[data-reset-expired]') && !session.user && session.configured) {
      // Reset needs a recovery session. If none is present, show the expired state.
      if (!window.location.hash.includes('access_token') && params.get('type') !== 'recovery') {
        document.querySelector('[data-reset-form]').hidden = true;
        document.querySelector('[data-reset-expired]').hidden = false;
      }
    }
  }

  const form = document.querySelector('form[data-auth-form]');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const auth = window.PhotoMigrateAuth;
      const kind = form.getAttribute('data-auth-form');
      const alertBox = document.querySelector('[data-form-alert]');
      const emailInput = form.querySelector('input[type="email"]');
      const pwInput = form.querySelector('input[name="password"]');
      const emailErr = form.querySelector('[data-error-email]');
      const pwErr = form.querySelector('[data-error-password]');
      const submit = form.querySelector('button[type="submit"]');
      showAlert(alertBox, '');
      if (emailErr) { emailErr.hidden = true; emailErr.textContent = ''; }
      if (pwErr) { pwErr.hidden = true; pwErr.textContent = ''; }

      if (!auth) {
        showAlert(alertBox, CLOSED);
        return;
      }
      const session = await auth.refreshSession();
      if (!session.configured) {
        showAlert(alertBox, CLOSED);
        return;
      }

      let hasError = false;
      if (emailInput) {
        const email = emailInput.value.trim();
        if (!email || !validEmail(email)) {
          emailInput.setAttribute('aria-invalid', 'true');
          if (emailErr) {
            emailErr.textContent = !email ? 'Enter your email address.' : 'Enter a valid email address.';
            emailErr.hidden = false;
          }
          hasError = true;
        } else {
          emailInput.removeAttribute('aria-invalid');
        }
      }
      if (pwInput) {
        if (pwInput.hasAttribute('data-live-pw')) {
          if (!updatePwRules(form, true)) {
            pwInput.setAttribute('aria-invalid', 'true');
            if (pwErr) { pwErr.textContent = 'Use at least 10 characters, with a letter and a number.'; pwErr.hidden = false; }
            hasError = true;
          } else pwInput.removeAttribute('aria-invalid');
        } else if (!pwInput.value) {
          pwInput.setAttribute('aria-invalid', 'true');
          if (pwErr) { pwErr.textContent = 'Enter your password.'; pwErr.hidden = false; }
          hasError = true;
        }
      }
      if (hasError) return;

      submit.disabled = true;
      submit.setAttribute('aria-busy', 'true');
      try {
        if (kind === 'signin') {
          const result = await auth.signIn({ email: emailInput.value.trim(), password: pwInput.value });
          if (result.status === 503) return showAlert(alertBox, CLOSED);
          if (result.status === 429) return showAlert(alertBox, 'Too many attempts. Try again later.');
          if (!result.ok) return showAlert(alertBox, GENERIC_SIGNIN);
          const intent = new URLSearchParams(window.location.search).get('intent');
          if (intent === 'waitlist') {
            form.hidden = true;
            const joinBtn = document.querySelector('[data-join-waitlist]');
            if (joinBtn) joinBtn.hidden = false;
            return;
          }
          window.location.assign('/account');
          return;
        }
        if (kind === 'signup') {
          const ageBox = form.querySelector('[name="ageConfirmed"]');
          if (!ageBox || !ageBox.checked) {
            showAlert(alertBox, "Confirm that you're 16 or older.");
            submit.disabled = false;
            submit.removeAttribute('aria-busy');
            return;
          }
          const result = await auth.signUp({ email: emailInput.value.trim(), password: pwInput.value, ageConfirmed: true });
          if (result.status === 503) return showAlert(alertBox, CLOSED);
          if (result.status === 429) return showAlert(alertBox, 'Too many attempts. Try again later.');
          if (!result.ok) return showAlert(alertBox, result.data.error || 'Could not create the account.');
          if (result.data.confirmationRequired) {
            window.location.assign('/check-email?flow=signup');
            return;
          }
          const intent = new URLSearchParams(window.location.search).get('intent');
          if (intent === 'waitlist' && window.join_waitlist) await window.join_waitlist('photo-migrate');
          window.location.assign(intent === 'waitlist' ? '/waitlist/confirmed?product=photo-migrate' : '/account');
          return;
        }
        if (kind === 'forgot') {
          const result = await auth.forgotPassword(emailInput.value.trim());
          if (result.status === 503) return showAlert(alertBox, CLOSED);
          window.location.assign('/check-email?flow=reset');
          return;
        }
        if (kind === 'reset') {
          const result = await auth.resetPassword(pwInput.value);
          if (!result.ok) return showAlert(alertBox, result.data.error || 'That reset link is invalid or expired.');
          window.location.assign('/signin');
        }
      } catch {
        showAlert(alertBox, "Couldn't reach the server. Nothing was changed.");
      } finally {
        submit.disabled = false;
        submit.removeAttribute('aria-busy');
      }
    });
  }

  const joinBtn = document.querySelector('[data-join-waitlist]');
  if (joinBtn) {
    joinBtn.addEventListener('click', async () => {
      joinBtn.disabled = true;
      if (window.join_waitlist) await window.join_waitlist('photo-migrate');
      window.location.assign('/waitlist/confirmed?product=photo-migrate');
    });
  }

  boot();
})();

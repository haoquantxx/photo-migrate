(() => {
  let csrfToken = '';
  const request = async (url, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { 'content-type': 'application/json', ...(options.headers || {}) };
    if (csrfToken && method !== 'GET' && method !== 'HEAD') headers['X-CSRF-Token'] = csrfToken;
    const response = await fetch(url, { ...options, headers });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(value.error || 'Request failed');
    return value;
  };
  const records = document.querySelector('#transfer-list');

  function showRecords(items) {
    records.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('p'); empty.className = 'muted';
      empty.textContent = 'No transfer records yet. Add a note after running an import on your Mac.';
      records.append(empty); return;
    }
    for (const item of items) {
      const row = document.createElement('div'); row.className = 'list-row';
      const left = document.createElement('div'), name = document.createElement('b'), date = document.createElement('small');
      name.textContent = item.label; date.textContent = new Date(item.created_at).toLocaleString(); left.append(name, date);
      const status = document.createElement('span'); status.className = 'pill green'; status.textContent = item.status || 'recorded';
      row.append(left, status); records.append(row);
    }
  }

  async function init() {
    try {
      await window.photoMigrateAuthReady;
      csrfToken = window.photoMigrateCsrfToken?.() || '';
      const data = await request('/api/me');
      showRecords(data.transfers || []);
      const billingCard = document.querySelector('#billing');
      if (billingCard && !billingCard.hidden) {
        const billing = await request('/api/billing/status');
        document.querySelector('#subscription-status').textContent = `Plan status: ${billing.status}`;
        if (['active', 'trialing', 'past_due'].includes(billing.status)) document.querySelector('#checkout').hidden = true;
      }
    } catch { location.href = '/signin?next=/dashboard.html'; }
  }

  document.querySelector('#transfer-form').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget;
    try {
      const data = await request('/api/transfers', { method: 'POST', body: JSON.stringify({ label: new FormData(form).get('label') }) });
      showRecords(data.transfers); form.reset();
    } catch (error) { alert(error.message); }
  });

  document.querySelector('#checkout').addEventListener('click', async () => {
    const out = document.querySelector('#billing-message'); out.textContent = 'Opening secure checkout…';
    try { const { url } = await request('/api/billing/checkout', { method: 'POST', body: '{}' }); location.href = url; }
    catch (error) { out.textContent = error.message; }
  });

  const log = document.querySelector('#chat-log');
  document.querySelector('#chat-form').addEventListener('submit', async event => {
    event.preventDefault(); const input = document.querySelector('#chat-input'), question = input.value.trim(); if (!question) return;
    const user = document.createElement('div'); user.className = 'bubble user'; user.textContent = question; log.append(user); input.value = '';
    const pending = document.createElement('div'); pending.className = 'bubble assistant'; pending.textContent = 'Thinking…'; log.append(pending); log.scrollTop = log.scrollHeight;
    try { const answer = await request('/api/support/chat', { method: 'POST', body: JSON.stringify({ message: question }) }); pending.textContent = answer.reply; }
    catch (error) { pending.textContent = error.message; }
    log.scrollTop = log.scrollHeight;
  });

  const bugBtn = document.querySelector('#open-bug-modal');
  const bugDialog = document.querySelector('#bug-dialog');
  const bugForm = document.querySelector('#bug-form');
  const bugCancel = document.querySelector('#bug-cancel');
  const bugStatus = document.querySelector('#bug-status');
  if (bugBtn && bugDialog) {
    bugBtn.addEventListener('click', () => { if (bugStatus) bugStatus.textContent = ''; bugDialog.showModal(); });
    if (bugCancel) bugCancel.addEventListener('click', () => bugDialog.close());
    if (bugForm) {
      bugForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
          await request('/api/bugs', {
            method: 'POST',
            body: JSON.stringify({
              title: document.querySelector('#bug-subject').value.trim(),
              description: document.querySelector('#bug-description').value.trim(),
            }),
          });
          if (bugStatus) bugStatus.textContent = 'Bug report sent. Thank you!';
          bugForm.reset();
          setTimeout(() => bugDialog.close(), 900);
        } catch (error) {
          if (bugStatus) bugStatus.textContent = error.message;
        }
      });
    }
  }

  const chatToggle = document.querySelector('#support-chat-toggle');
  const chatClose = document.querySelector('#support-chat-close');
  const chatPanel = document.querySelector('#support-chat-panel');
  const floatForm = document.querySelector('#support-chat-form');
  const floatInput = document.querySelector('#support-chat-input');
  const floatMessages = document.querySelector('#support-messages');
  if (chatToggle && chatPanel) {
    const toggle = (open) => { chatPanel.hidden = !open; chatToggle.setAttribute('aria-expanded', String(open)); };
    chatToggle.addEventListener('click', () => toggle(chatPanel.hidden));
    if (chatClose) chatClose.addEventListener('click', () => toggle(false));
    if (floatForm && floatInput && floatMessages) {
      floatForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const question = floatInput.value.trim();
        if (!question) return;
        const userP = document.createElement('p'); userP.className = 'support-msg user'; userP.textContent = question;
        floatMessages.append(userP); floatInput.value = '';
        try {
          const answer = await request('/api/chat', { method: 'POST', body: JSON.stringify({ message: question }) });
          const botP = document.createElement('p'); botP.className = 'support-msg bot'; botP.textContent = answer.reply;
          floatMessages.append(botP);
        } catch (error) {
          const errP = document.createElement('p'); errP.className = 'support-msg bot'; errP.textContent = error.message;
          floatMessages.append(errP);
        }
        floatMessages.scrollTop = floatMessages.scrollHeight;
      });
    }
  }

  init();
})();

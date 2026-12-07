/*
 * Photo Migrate Supabase repository.
 * Adapted from music-migrate's PostgREST repository pattern: user reads/writes use
 * the user's JWT and anon key so Postgres RLS remains the final data boundary.
 * Webhook and anonymous native bug reports use the server secret key only.
 */
const { currentSession } = require('../lib/context');

function createSupabaseStore(options = {}) {
  function getConfig() {
    const rawUrl = options.url !== undefined ? options.url : process.env.SUPABASE_URL;
    const rawSecret = options.secretKey !== undefined ? options.secretKey : (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
    const rawAnon = options.anonKey !== undefined ? options.anonKey : process.env.SUPABASE_ANON_KEY;
    const baseUrl = String(rawUrl || '').trim().replace(/\/+$/, '');
    const secretKey = String(rawSecret || '').trim();
    const anonKey = String(rawAnon || '').trim();
    return { baseUrl, secretKey, anonKey, configured: Boolean(baseUrl && (secretKey || anonKey)) };
  }

  function actorOrCurrent(actor) { return actor || currentSession()?.user || null; }

  async function rest(resource, options = {}, actor = null, useServerSecret = false) {
    const { baseUrl, secretKey, anonKey } = getConfig();
    const user = actorOrCurrent(actor);
    const useUser = Boolean(user?.accessToken && anonKey && !useServerSecret);
    const apiKey = useUser ? anonKey : secretKey;
    if (!baseUrl || !apiKey) {
      const error = new Error('Database is not configured. Set Supabase URL and API keys in the project environment file.');
      error.status = 503;
      throw error;
    }
    const headers = {
      apikey: apiKey,
      ...(useUser ? { authorization: `Bearer ${user.accessToken}` } : apiKey.split('.').length === 3 ? { authorization: `Bearer ${apiKey}` } : {}),
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options.prefer ? { prefer: options.prefer } : {})
    };
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await fetch(`${baseUrl}/rest/v1/${resource}`, {
        method: options.method || 'GET',
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: AbortSignal.timeout(6000)
      });
      if (![502, 503, 504].includes(response.status) || attempt === 1) break;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    const text = await response.text();
    if (!response.ok) {
      const error = new Error(`Supabase REST ${response.status}: ${text.slice(0, 200)}`);
      error.status = response.status === 401 || response.status === 403 ? 403 : 502;
      throw error;
    }
    return text ? JSON.parse(text) : null;
  }

  function actorId(actor) {
    const user = actorOrCurrent(actor);
    if (!user?.id || !user?.accessToken) {
      const error = new Error('Sign in to access your saved data.'); error.status = 401; throw error;
    }
    return user;
  }

  async function listTransfers(actor) {
    const user = actorId(actor);
    return (await rest(`transfers?select=id,label,status,created_at&user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=50`, {}, user)) || [];
  }
  async function addTransfer(actor, label) {
    const user = actorId(actor);
    await rest('transfers?select=id', { method: 'POST', body: { user_id: user.id, label, status: 'recorded' }, prefer: 'return=representation' }, user);
    return listTransfers(user);
  }
  async function addTicket(actor, { kind, message, contact, reply }) {
    const user = actor ? actorId(actor) : null;
    return rest('support_tickets?select=id,created_at', {
      method: 'POST',
      body: { user_id: user?.id || null, kind, message, contact: contact || null, reply: reply || null, status: 'open' },
      prefer: 'return=representation'
    }, user, !user);
  }
  async function getSubscription(actor) {
    const user = actorId(actor);
    const rows = await rest(`subscriptions?select=status&user_id=eq.${encodeURIComponent(user.id)}&limit=1`, {}, user);
    return rows?.[0] || null;
  }
  async function saveSubscription(userId, customerId, subscriptionId, status) {
    return rest('subscriptions?on_conflict=user_id&select=user_id,status', {
      method: 'POST',
      body: { user_id: userId, stripe_customer_id: customerId, stripe_subscription_id: subscriptionId, status, updated_at: new Date().toISOString() },
      prefer: 'resolution=merge-duplicates,return=representation'
    }, null, true);
  }
  function status() {
    const { baseUrl, secretKey, anonKey } = getConfig();
    let host = null;
    if (baseUrl) { try { host = new URL(baseUrl).host; } catch { host = null; } }
    return { configured: Boolean(baseUrl && (secretKey || anonKey)), host };
  }

  return { configured: () => status().configured, status, listTransfers, addTransfer, addTicket, getSubscription, saveSubscription };
}

const defaultStore = createSupabaseStore();
module.exports = { createSupabaseStore, defaultStore };

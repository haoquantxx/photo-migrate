'use strict';

/**
 * Thin HTTP API routes for Photo Migrate (src/api/routes.js).
 * Architecture Rule #2: Never touches src/db/ directly — delegates all business logic to src/services/.
 */

const transfers = require('../services/transfers');
const billing = require('../services/billing');
const support = require('../services/support');
const jobs = require('../services/jobs');
const ai = require('../ai');
const { currentSession } = require('../lib/context');
const { readJson, readBody, sendJson, checkOrigin } = require('../lib/http');
const { clientIp, createRateLimiter } = require('./auth');

const supportLimiter = createRateLimiter();

function limited(req, res, bucket, max = 12) {
  const gate = supportLimiter.consume(`${bucket}:${clientIp(req)}`, { limit: max, windowMs: 60_000 });
  if (!gate.ok) {
    sendJson(res, 429, { error: 'Too many requests. Please wait a minute and try again.' }, { 'Retry-After': String(gate.retryAfter) });
    return true;
  }
  return false;
}

function currentUser() {
  return currentSession()?.user || null;
}

async function handle(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/health') {
    return sendJson(res, 200, {
      ok: true,
      databaseConfigured: transfers.isDatabaseConfigured(),
      aiConfigured: ai.settings().configured,
      billingConfigured: process.env.BILLING_ENABLED === '1' && Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID),
      billingEnabled: process.env.BILLING_ENABLED === '1',
    });
  }
  if (req.method !== 'GET' && !checkOrigin(req)) {
    return sendJson(res, 403, { error: 'Request origin was not accepted.' });
  }

  if (route === 'GET /api/me') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    return sendJson(res, 200, { user: { id: user.id, email: user.email }, transfers: await transfers.listTransfers(user) });
  }
  if (route === 'POST /api/transfers') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    const body = await readJson(req);
    return sendJson(res, 201, { transfers: await transfers.recordTransfer(user, body.label) });
  }
  if (route === 'GET /api/jobs') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    return sendJson(res, 200, { jobs: await jobs.listJobs(user) });
  }
  if (route === 'POST /api/jobs') {
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    const body = await readJson(req);
    return sendJson(res, 202, { job: await jobs.enqueueJob(user, body) });
  }
  if (route === 'POST /api/support/native-tickets' || route === 'POST /api/bugs') {
    if (limited(req, res, 'native-ticket', 3)) return;
    const body = await readJson(req, 12_000);
    return sendJson(res, 201, await support.submitBug(currentUser(), body));
  }
  if (route === 'POST /api/support/chat' || route === 'POST /api/chat') {
    if (limited(req, res, 'chat', 12)) return;
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to chat with support.' });
    const body = await readJson(req);
    return sendJson(res, 200, await support.chatWithSupport(user, body.message));
  }
  if (route === 'POST /api/billing/checkout') {
    if (process.env.BILLING_ENABLED !== '1') return sendJson(res, 404, { error: 'Route not found.' });
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    const origin = process.env.APP_BASE_URL || `http://${req.headers.host}`;
    return sendJson(res, 200, await billing.createCheckout(user, origin));
  }
  if (route === 'GET /api/billing/status') {
    if (process.env.BILLING_ENABLED !== '1') return sendJson(res, 404, { error: 'Route not found.' });
    const user = currentUser();
    if (!user) return sendJson(res, 401, { error: 'Sign in to continue.' });
    return sendJson(res, 200, await billing.getBillingStatus(user));
  }
  return sendJson(res, 404, { error: 'Route not found.' });
}

async function webhook(req, res) {
  if (process.env.BILLING_ENABLED !== '1') return sendJson(res, 404, { error: 'Route not found.' });
  const raw = await readBody(req, 1_000_000);
  return sendJson(res, 200, await billing.processWebhook(raw, req.headers['stripe-signature']));
}

module.exports = { handle, webhook };

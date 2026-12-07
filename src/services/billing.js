'use strict';

const stripe = require('../integrations/payments/stripe');
const { defaultStore: store } = require('../db/supabase-store');

async function getBillingStatus(user) {
  const subscription = await store.getSubscription(user);
  const status = subscription?.status || 'inactive';
  return { status, paid: ['active', 'trialing'].includes(status) };
}

async function createCheckout(user, origin) {
  const subscription = await store.getSubscription(user);
  if (subscription && ['active', 'trialing', 'past_due'].includes(subscription.status)) {
    throw Object.assign(
      new Error(`Your plan is ${subscription.status}. Contact support if you need to change it.`),
      { status: 409 }
    );
  }
  return stripe.checkout(user, origin);
}

async function processWebhook(raw, signature) {
  if (!stripe.verifyWebhook(raw, signature)) {
    throw Object.assign(new Error('Invalid Stripe signature.'), { status: 400 });
  }
  const event = JSON.parse(raw.toString('utf8'));
  const obj = event.data?.object || {};
  if (['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
    const userId = obj.metadata?.user_id || obj.client_reference_id;
    const status = event.type === 'checkout.session.completed'
      ? 'active'
      : (obj.status || (event.type.endsWith('deleted') ? 'canceled' : 'active'));
    if (userId) {
      await store.saveSubscription(userId, String(obj.customer || ''), String(obj.subscription || obj.id || ''), String(status));
    }
  }
  return { received: true };
}

module.exports = { getBillingStatus, createCheckout, processWebhook };

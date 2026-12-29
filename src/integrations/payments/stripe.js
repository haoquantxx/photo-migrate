const crypto = require('node:crypto');
async function checkout(user, origin) {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_PRICE_ID) { const error = new Error('Checkout is not configured. Set STRIPE_SECRET_KEY and STRIPE_PRICE_ID.'); error.status = 503; throw error; }
  const params = new URLSearchParams({ mode: 'subscription', 'line_items[0][price]': process.env.STRIPE_PRICE_ID, 'line_items[0][quantity]': '1', success_url: `${origin}/dashboard.html?billing=success`, cancel_url: `${origin}/dashboard.html?billing=cancelled`, client_reference_id: user.id, customer_email: user.email, 'metadata[user_id]': user.id, 'subscription_data[metadata][user_id]': user.id });
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body: params });
  const data = await response.json();
  if (!response.ok) { const error = new Error(data.error?.message || 'Stripe checkout could not be created.'); error.status = 502; throw error; }
  return { url: data.url };
}
function verifyWebhook(raw, signatureHeader) {
  if (!process.env.STRIPE_WEBHOOK_SECRET) return false;
  const pieces = String(signatureHeader || '').split(',').map(part => part.split('='));
  const timestamp = Number(pieces.find(([key]) => key === 't')?.[1]);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const signed = Buffer.concat([Buffer.from(`${timestamp}.`), raw]);
  const expected = crypto.createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(signed).digest();
  return pieces.filter(([key]) => key === 'v1').some(([, signature]) => {
    const given = Buffer.from(signature || '', 'hex');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}
module.exports = { checkout, verifyWebhook };

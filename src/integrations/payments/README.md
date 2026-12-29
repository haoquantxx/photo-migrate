# Payments

`stripe.js` adapts the server-side provider pattern for creating hosted Stripe Checkout sessions and validating webhook signatures. Create a recurring Stripe Price and set its ID and secret key in the server environment. Payment provider credentials never enter browser code. The music-migrate project has no payment adapter, so this module is photo-migrate-specific.

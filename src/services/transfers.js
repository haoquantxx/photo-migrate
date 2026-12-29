'use strict';

const { defaultStore: store } = require('../db/supabase-store');

async function listTransfers(user) {
  return store.listTransfers(user);
}

async function recordTransfer(user, label) {
  const clean = String(label || '').trim().slice(0, 100);
  if (clean.length < 2) {
    throw Object.assign(new Error('Enter a transfer name with at least 2 characters.'), { status: 400 });
  }
  return store.addTransfer(user, clean);
}

function isDatabaseConfigured() {
  return store.configured();
}

module.exports = { listTransfers, recordTransfer, isDatabaseConfigured };

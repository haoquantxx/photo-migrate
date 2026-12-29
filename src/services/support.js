'use strict';

const { defaultStore: store } = require('../db/supabase-store');
const ai = require('../ai');

const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));

async function submitBug(user, body) {
  const title = String(body.title || '').trim().slice(0, 120);
  const details = String(body.message || body.description || '').trim().slice(0, 4500);
  const contact = String(body.contact || '').trim().slice(0, 254);
  if (title.length < 3 || details.length < 10) {
    throw Object.assign(new Error('Add a short title and at least 10 characters describing the problem.'), { status: 400 });
  }
  if (contact && !validEmail(contact)) {
    throw Object.assign(new Error('Enter a valid reply email or leave it blank.'), { status: 400 });
  }
  const context = [
    body.app_version && `App version: ${String(body.app_version).slice(0, 40)}`,
    body.os_version && `macOS: ${String(body.os_version).slice(0, 80)}`,
  ].filter(Boolean).join('\n');
  const message = [`Subject: ${title}`, details, context].filter(Boolean).join('\n\n').slice(0, 5000);
  await store.addTicket(user || null, { kind: 'bug', message, contact });
  return { ok: true };
}

async function chatWithSupport(user, rawMessage) {
  const message = String(rawMessage || '').trim().slice(0, 2000);
  if (message.length < 2) {
    throw Object.assign(new Error('Enter a support question.'), { status: 400 });
  }
  const reply = await ai.answer(message);
  await store.addTicket(user, { kind: 'chat', message, reply });
  return { reply };
}

module.exports = { submitBug, chatWithSupport };

const { settings, generate } = require('./model-client');

const SUPPORT_SYSTEM = `You are Photo Migrate product support. Help troubleshoot macOS iPhone photo imports, original file verification, account setup, and dashboard issues. Be concise, practical, and kind. Never ask for passwords, payment details, or private photos. Do not claim that you can see the user's phone or that a transfer happened. Photo files stay on the customer's Mac. If a problem is unresolved, tell them to open the native Mac app report window with iPhoneMediaTool report-bug.`;

async function answer(question) {
  if (!settings().configured) return 'AI chat is not configured yet. You can still report a bug from the native Mac app with `iPhoneMediaTool report-bug`, or follow the Mac setup guide for step-by-step help.';
  return generate(SUPPORT_SYSTEM, String(question).trim().slice(0, 2000));
}

module.exports = { answer, status: settings };

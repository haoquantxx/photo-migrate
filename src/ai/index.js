'use strict';

/**
 * Unified AI entry point (Architecture Rule #3).
 * Routes requests to OpenAI, Anthropic, or Gemini via a single switch statement,
 * delegating to model-client.js and support.js.
 */

const modelClient = require('./model-client');
const { answer } = require('./support');

async function generateText({ provider = process.env.AI_PROVIDER || 'openai', prompt, system = '' } = {}) {
  switch (String(provider).toLowerCase()) {
    case 'openai':
    case 'anthropic':
    case 'gemini':
      if (typeof modelClient.complete === 'function') {
        return modelClient.complete({ provider, prompt, system });
      }
      return answer(prompt);
    default:
      return answer(prompt);
  }
}

module.exports = {
  generateText,
  answer,
  settings: modelClient.settings,
  modelClient,
};

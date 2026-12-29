/*
 * Provider-independent AI client adapted from music-migrate's provider registry,
 * retry/backoff, and response-normalization helpers.
 */
const PROVIDERS = {
  openai: {
    label: 'OpenAI', key: () => process.env.OPENAI_API_KEY,
    endpoint: 'https://api.openai.com/v1/responses'
  },
  anthropic: {
    label: 'Anthropic', key: () => process.env.ANTHROPIC_API_KEY,
    endpoint: 'https://api.anthropic.com/v1/messages'
  },
  gemini: {
    label: 'Google Gemini', key: () => process.env.GEMINI_API_KEY,
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/'
  }
};

function settings() {
  const provider = String(process.env.AI_PROVIDER || 'openai').trim().toLowerCase();
  const descriptor = PROVIDERS[provider];
  const model = String(process.env.AI_MODEL || 'gpt-4o-mini').trim();
  return { provider, descriptor, model, configured: Boolean(descriptor?.key() && model) };
}

async function requestJson(url, options, label) {
  const delays = [900, 1800];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(35_000) });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (response.ok) return data;
    const message = data.error?.message || data.message || `HTTP ${response.status}`;
    const error = new Error(`${label} request failed (${response.status}): ${String(message).slice(0, 220)}`);
    error.status = response.status;
    if (![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) throw error;
    const retryAfter = Math.min(Number(response.headers.get('retry-after')) || 0, 3);
    await new Promise(resolve => setTimeout(resolve, retryAfter ? retryAfter * 1000 : delays[attempt]));
  }
  throw new Error(`${label} request failed.`);
}

function outputText(provider, response) {
  if (provider === 'openai') {
    if (response.status === 'incomplete') throw new Error('The support reply was incomplete. Please try again.');
    if (response.output_text) return response.output_text;
    for (const item of response.output || []) for (const part of item.content || []) {
      if (part.type === 'refusal') throw new Error('The model could not answer that support request.');
      if (part.type === 'output_text' && part.text) return part.text;
    }
  } else if (provider === 'anthropic') {
    const text = (response.content || []).filter(part => part.type === 'text').map(part => part.text).join('\n');
    if (text) return text;
  } else if (provider === 'gemini') {
    const text = (response.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('\n');
    if (text) return text;
  }
  throw new Error('The AI provider returned no usable support reply.');
}

async function generate(system, prompt) {
  const config = settings();
  if (!config.descriptor) throw new Error('Set AI_PROVIDER to openai, anthropic, or gemini.');
  if (!config.descriptor.key()) throw new Error(`Set the ${config.provider.toUpperCase()} API key in the project environment file.`);
  let url, headers, body;
  if (config.provider === 'openai') {
    url = config.descriptor.endpoint;
    headers = { authorization: `Bearer ${config.descriptor.key()}` };
    body = { model: config.model, input: [
      { role: 'system', content: [{ type: 'input_text', text: system }] },
      { role: 'user', content: [{ type: 'input_text', text: prompt }] }
    ], max_output_tokens: 500 };
  } else if (config.provider === 'anthropic') {
    url = config.descriptor.endpoint;
    headers = { 'x-api-key': config.descriptor.key(), 'anthropic-version': '2023-06-01' };
    body = { model: config.model, max_tokens: 500, system, messages: [{ role: 'user', content: prompt }] };
  } else {
    url = `${config.descriptor.endpoint}${encodeURIComponent(config.model)}:generateContent`;
    headers = { 'x-goog-api-key': config.descriptor.key() };
    body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 500, temperature: 0.2 } };
  }
  const response = await requestJson(url, { method: 'POST', headers, body: JSON.stringify(body) }, config.descriptor.label);
  return outputText(config.provider, response).trim().slice(0, 3000);
}

module.exports = { PROVIDERS, settings, requestJson, outputText, generate };

// Writer AIs and voice services. Requests go straight from this device to the provider.
import {SEED, spokenText} from './core.js';

const SPICY = 'https://api.spicyapi.ai', NANO = 'https://nano-gpt.com/api/v1', NANO_SEED = 'bytedance/seed-tts-3.0';
export const WRITERS = {
  spicy: ['SpicyAPI (Claude, GPT, Gemini and more)', SPICY + '/v1'],
  nano: ['NanoGPT (Claude, GPT, Gemini and more)', NANO],
  openrouter: ['OpenRouter', 'https://openrouter.ai/api/v1'],
  openai: ['OpenAI', 'https://api.openai.com/v1'],
  gemini: ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  custom: ['Other (OpenAI-compatible)', ''],
};
export const VOICES = {
  spicy: ['SpicyAPI', SPICY + '/api/v1'],
  nano: ['NanoGPT', NANO],
  openai: ['OpenAI', 'https://api.openai.com/v1'],
  custom: ['Other (OpenAI-compatible)', ''],
};
export const DEFAULTS = {
  writer: {type: 'spicy', base: WRITERS.spicy[1], model: 'google/gemini-3.8-flash/chat'},
  voice: {type: 'spicy', base: VOICES.spicy[1], model: SEED, voices: []},
};
// The model filled in when a service is chosen.
export const SUGGESTED = {
  writer: {spicy: DEFAULTS.writer.model, nano: 'google/gemini-3.8-flash'},
  voice: {spicy: SEED, nano: NANO_SEED},
};
export const hostOf = base => { try { return new URL(base).host; } catch { return ''; } };
// The voice demos, under the IDs this service uses. `clip` names the demo file. NanoGPT calls Joanne "joanne_en".
export function demosFor(v, demos) {
  if (v.type === 'spicy' && v.model === SEED) return demos.map(d => ({...d, clip: d.id}));
  if (v.type !== 'nano' || v.model !== NANO_SEED) return [];
  return demos.map(d => ({...d, clip: d.id, id: d.name.toLowerCase().replace(/ /g, '_') + '_en'})).filter(d => v.voices?.includes(d.id));
}
export const usesTags = v => /seed-(speech|tts)-3/i.test(v.model);

class HttpError extends Error {
  constructor(status, code, detail) {
    const hint = {401: 'Check your API key.', 402: 'Check your balance or spending cap.', 403: 'This key cannot use that model.',
      404: 'Check the model name and address.', 429: 'Rate limit reached. Wait, then try again.'}[status];
    super([hint, detail, `(error ${code || status})`].filter(Boolean).join(' '));
    Object.assign(this, {status, code, fatal: [401, 402, 403, 404].includes(status)});
  }
}
// A phone that sleeps or switches network drops requests. Those are worth trying again, other errors are not.
let slept = 0;
document.addEventListener('visibilitychange', () => { slept = Date.now(); });
export const dropped = e => !!e.network || e instanceof TypeError || e.name === 'AbortError';

async function request(url, {key, body, headers = {}, timeout = 60000}) {
  const host = new URL(url).host, began = Date.now();
  let r;
  try {
    r = await fetch(url, {method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeout),
      headers: {...(key && {Authorization: 'Bearer ' + key}), ...(body && {'Content-Type': 'application/json'}), ...headers},
      body: body && JSON.stringify(body)});
  } catch (e) {
    const late = e.name === 'TimeoutError';
    throw Object.assign(Error(late ? `${host} took too long. Try again.`
      : `Could not reach ${host}. Check your connection. If it works elsewhere, this provider may not allow browser apps.`), {network: !late || slept > began});
  }
  if (!r.ok) {
    const x = await r.json().catch(() => ({}));
    throw new HttpError(r.status, Number(x.code) || 0, x.error?.message || x.msg || x.message || '');
  }
  return r;
}

export async function chat(w, key, prompt) {
  const r = await request(w.base + '/chat/completions', {key, timeout: 300000,
    body: {model: w.model, messages: [{role: 'user', content: prompt}]}});
  const text = (await r.json()).choices?.[0]?.message?.content;
  if (!text) throw Object.assign(Error('The model returned an empty reply. Try again, or use another model.'), {unreadable: true});
  return text;
}
export async function writerModels(w, key) {
  const nano = w.type === 'nano', list = (await (await request(w.base + (nano ? '/models?detailed=true' : '/models'), {key})).json()).data || [];
  return byId(list.filter(m => !m.task || m.task === 'chat').map(m => nano ? {id: m.id, name: m.name, ...nanoCost(m)} : {id: m.id}));
}
const byId = list => list.sort((a, b) => a.id < b.id ? -1 : 1);
const dollars = n => '$' + n.toFixed(n && n < .1 ? 3 : 2);
// NanoGPT says which models its subscription covers, and what the others cost per million tokens in and out.
function nanoCost({subscription: s, pricing: p}) {
  if (s?.included) return {plan: true, cost: s.inputTokenMultiplier > 1 ? `Plan ×${s.inputTokenMultiplier}` : 'Plan'};
  return {plan: false, cost: p?.prompt > 0 && p.completion > 0 ? `${dollars(p.prompt)} · ${dollars(p.completion)}` : 'Paid'};
}
// NanoGPT lists music and effects next to speech. Keep speech models that have voices and fit our longest line.
async function nanoVoices(v, key) {
  const list = (await (await request(v.base + '/audio-models?type=tts&detailed=true', {key})).json()).data || [];
  return list.filter(m => m.supported_parameters?.voices?.length && !m.pricing?.per_generation && (m.supported_parameters.max_chars || 1000) >= 1000);
}
export async function voiceModels(v, key) {
  if (v.type === 'nano') return byId((await nanoVoices(v, key)).map(m => ({id: m.id, name: m.name, cost: m.pricing?.per_thousand_chars ? dollars(m.pricing.per_thousand_chars) : ''})));
  if (v.type !== 'spicy') return (await writerModels(v, key)).filter(m => /tts|speech|voice|audio/i.test(m.id));
  const x = await (await request(v.base + '/models?task=text-to-speech&limit=100', {key})).json();
  return x.data.items.map(m => ({id: m.model}));
}
// SpicyAPI and NanoGPT publish what each model accepts, including its voices.
export async function describe(v, key) {
  if (v.type === 'nano') {
    const m = (await nanoVoices(v, key)).find(x => x.id === v.model), p = m?.supported_parameters;
    if (!m) throw Error('NanoGPT has no voice model with that name.');
    const formats = [p.response_format?.values, p.output_formats].flat();
    return {voices: p.voices, fields: null, rate: m.pricing?.per_thousand_chars || null, wav: formats.includes('wav') || /^(tts-1|gpt-4o-mini-tts)/.test(m.id)};
  }
  const x = await (await request(`${v.base}/models/${v.model}`, {key})).json(), p = x.data.inputSchema.properties;
  return {voices: p.voice_id?.enum || [], fields: {voice_id: !!p.voice_id, instructions: !!p.instructions, wav: !!p.output_format?.enum?.includes('wav')}};
}

export function takeRequest(v, book, row) {
  const role = book.roles.find(r => r.name === row.role), voice = role?.voice_id;
  const text = spokenText(row, book.pronunciation, usesTags(v));
  const instructions = (row.instructions || role?.notes || 'Read naturally.').slice(0, 1000);
  if (v.type === 'nano') return {model: v.model, voice, input: text, instructions, ...(v.wav && {response_format: 'wav'})};
  if (v.type !== 'spicy') return {model: v.model, voice, input: text, instructions, response_format: 'wav'};
  const f = v.fields || {voice_id: true, instructions: true, wav: true};
  return {model: v.model, input: {text, ...(f.voice_id && {voice_id: voice}),
    ...(f.instructions && {instructions}), ...(f.wav && {output_format: 'wav'})}};
}
// Changing anything a voice hears gives the take a new key. Old audio stays available.
export const takeKey = (v, book, row) => JSON.stringify([v.base, takeRequest(v, book, row), row.version]);

// From the listed price per 1,000 characters, for services that give no quote.
export const estimate = (v, req) => v.rate ? req.input.length / 1000 * v.rate : 0;

async function spicy(v, key, path, body, idem) {
  const r = await request(`${v.base}/jobs/${path}`, {key, body, headers: idem ? {'Idempotency-Key': idem} : {}});
  const x = await r.json();
  if (Number(x.code) !== 200 || !x.data) throw new HttpError(r.status, Number(x.code), x.msg || '');
  return x.data;
}
const amount = x => {
  const n = Number(x);
  if (x == null || !Number.isFinite(n) || n < 0) throw Error('The price quote could not be read. Nothing was submitted.');
  return n;
};

// save(job) must finish writing before each paid step, so an interrupted take is resumed and not bought twice.
export async function quote(v, key, req, job, save) {
  if (job.taskId) return 0;
  if (job.pending) {
    if (Date.now() - job.at > 23 * 3600e3) throw Error('An earlier submission was never confirmed. Check it in your SpicyAPI task log, then use Record again.');
    return job.max;
  }
  if (job.until > Date.now() + 30000) return job.max;
  const q = await spicy(v, key, 'quote', req);
  if (q.currency !== 'USD' || !q.quoteId) throw Error('Unexpected price quote. Nothing was submitted.');
  Object.assign(job, {quoteId: q.quoteId, price: q.estimatedCost, max: amount(q.maxCharge ?? q.estimatedCost),
    until: Date.parse(q.expiresAt), idem: crypto.randomUUID()});
  await save(job);
  return job.max;
}
export async function render(v, key, req, job, save, allowed) {
  if (v.type !== 'spicy') {
    const r = await request(v.base + '/audio/speech', {key, body: req, timeout: 180000});
    if (!/json/.test(r.headers.get('content-type') || '')) return r.arrayBuffer();
    // Some models answer with a link instead of the audio itself.
    const x = await r.json(), url = x.audioUrl || x.url;
    if (!url?.startsWith('https://')) throw Error(x.error?.message || 'No audio came back. Try another voice model.');
    try { return await (await request(url, {})).arrayBuffer(); }
    catch (e) { e.link = url; throw e; }
  }
  if (!job.taskId) {
    if (await quote(v, key, req, job, save) > allowed) throw Error('The price went up. Get a new price first.');
    if (!job.pending) { Object.assign(job, {pending: true, at: Date.now()}); await save(job); }
    let x;
    try { x = await spicy(v, key, 'createTask', {...req, quoteId: job.quoteId, expectedCost: job.price}, job.idem); }
    catch (e) {
      if (e.code === 40901) { Object.assign(job, {pending: false, until: 0}); await save(job); }
      throw e;
    }
    if (!x.taskId) throw Error('No task ID came back. Try again to resume this same submission.');
    Object.assign(job, {taskId: x.taskId, pending: false});
    await save(job);
  }
  for (let i = 0; i < 150; i++) {
    const x = await spicy(v, key, 'recordInfo?taskId=' + encodeURIComponent(job.taskId));
    Object.assign(job, {state: x.state, cost: x.cost, settled: x.settled});
    await save(job);
    if (['failed', 'expired', 'cancelled', 'canceled'].includes(x.state)) throw Error(`SpicyAPI reports this take ${x.state}. Use Record again to buy a new one.`);
    if (x.state === 'succeeded') {
      const url = x.output?.assets?.[0]?.url;
      if (!url?.startsWith('https://')) throw Error('No audio link came back. Try again.');
      try { return await (await request(url, {})).arrayBuffer(); }
      catch (e) { e.link = url; throw e; }
    }
    await new Promise(r => setTimeout(r, Math.min(2000 + i * 500, 6000)));
  }
  throw Error('Still waiting. Render again to keep checking. You will not be charged twice.');
}

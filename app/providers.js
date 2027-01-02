// Writer AIs and voice services. Requests go straight from this device to the provider.
import {SEED, ownBrackets, spokenText} from './core.js';

const SPICY = 'https://api.spicyapi.ai', NANO = 'https://nano-gpt.com/api/v1', NANO_SEED = 'bytedance/seed-tts-3.0';
export const WRITERS = {
  spicy: ['SpicyAPI', SPICY + '/v1'],
  nano: ['NanoGPT', NANO],
  openrouter: ['OpenRouter', 'https://openrouter.ai/api/v1'],
  openai: ['OpenAI', 'https://api.openai.com/v1'],
  gemini: ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  custom: ['Other', ''],
};
export const VOICES = {
  spicy: ['SpicyAPI', SPICY + '/api/v1'],
  nano: ['NanoGPT', NANO],
  openrouter: ['OpenRouter', 'https://openrouter.ai/api/v1'],
  openai: ['OpenAI', 'https://api.openai.com/v1'],
  custom: ['Other', ''],
};
export const SOUNDS = {spicy: VOICES.spicy, nano: VOICES.nano};
export const PICTURES = {...VOICES, gemini: WRITERS.gemini};
// Nothing is chosen for you. The first job that needs a model asks for one.
export const NONE = {writer: {type: '', base: '', model: ''}, voice: {type: '', base: '', model: '', voices: []}, sound: {type: '', base: '', model: ''}, picture: {type: '', base: '', model: ''}};
// What the app used before it asked. Books made then, and the sample, belong to these voices.
export const FIRST = {
  writer: {type: 'spicy', base: WRITERS.spicy[1], model: 'google/gemini-3.8-flash/chat'},
  voice: {type: 'spicy', base: VOICES.spicy[1], model: SEED, voices: []},
};
const MAKERS_BEFORE = {eleven: {spicy: 'elevenlabs/sound-effects-v3/text-to-audio', nano: 'elevenlabs/sound-effects/v3'}, seed: {spicy: 'bytedance/seed-audio-1.5/text-to-audio', nano: 'bytedance/seed-audio-1.0'}};
export const soundBefore = (maker, type) => ({type, base: SOUNDS[type][1], model: (MAKERS_BEFORE[maker] || MAKERS_BEFORE.eleven)[type], name: maker !== 'seed' ? 'ElevenLabs Sound Effects v3' : type === 'nano' ? 'Seed Audio 1.0' : 'Seed Audio 1.5'});
// Where each service lets you make a key.
export const KEYS = {'api.spicyapi.ai': 'https://spicyapi.ai', 'nano-gpt.com': 'https://nano-gpt.com/api', 'openrouter.ai': 'https://openrouter.ai/settings/keys', 'api.openai.com': 'https://platform.openai.com/api-keys', 'generativelanguage.googleapis.com': 'https://aistudio.google.com/apikey', 'api.elevenlabs.io': 'https://elevenlabs.io/app/settings/api-keys'};
export const hostOf = base => { try { return new URL(base).host; } catch { return ''; } };
// The voice demos, under the IDs this service uses. `clip` names the demo file. NanoGPT calls Joanne "joanne_en".
export function demosFor(v, demos) {
  if (v.type === 'spicy' && v.model === SEED) return demos.map(d => ({...d, clip: d.id}));
  if (v.type !== 'nano' || v.model !== NANO_SEED) return [];
  return demos.map(d => ({...d, clip: d.id, id: d.name.toLowerCase().replace(/ /g, '_') + '_en'})).filter(d => v.voices?.includes(d.id));
}
// Which models perform tags, and how each one writes them. The script keeps one set of names, so switching models keeps the acting.
// Some models read a tag they do not know aloud, so `only` lists everything such a model performs. '…' stands for the words a tag wraps.
// `open` models take directions in anyone's words, as their makers document. `guide` names the file that says how: tags-elevenlabs.md and so on.
// `effects` ones also make sounds of the scene, such as a gunshot.
// The third part, where there is one, is how the app wrote tags for these models before. Recordings from then are found by it, so it has to stay.
const same = (...names) => Object.fromEntries(names.map(x => [x, `[${x}]`]));
const laughs = x => ({laughs: x, laughing: x, 'laughing hysterically': x});
// Eleven v4 also reads exact sounds, written in IPA between slashes.
const ELEVEN = {open: true, guide: 'elevenlabs', effects: true, names: {whispering: '[whispers]', shouting: '[shouts]'}};
const INWORLD = {...laughs('[laugh]'), sighs: '[sigh]', coughs: '[cough]', yawns: '[yawn]', inhales: '[breathe]', 'inhales deeply': '[breathe]', 'clears throat': '[clear throat]', whispering: '[whisper]'};
const GROK = {only: {...laughs('[laugh]'), chuckles: '[chuckle]', giggles: '[giggle]', cries: '[cry]', sobs: '[cry]', sighs: '[sigh]', inhales: '[inhale]', 'inhales deeply': '[inhale]', exhales: '[exhale]', 'exhales sharply': '[exhale]', pants: '[breath]', 'clicks tongue': '[tongue-click]', 'smacks lips': '[lip-smack]', whispering: '<whisper>…</whisper>'}};
// Services name the same model differently, so every name is listed here.
const DIALECTS = [
  [/seed-(speech|tts)-3/i, {exact: true}],
  [/eleven(labs)?[-/](eleven[-_])?v4/i, {...ELEVEN, ipa: true}],
  [/eleven(labs)?[-/](eleven[-_])?v3/i, ELEVEN],
  [/fish-audio\/(s[23]|drama)/i, {open: true, guide: 'fish-audio'}],
  [/gemini-(2\.5|3\.1).*tts/i, {}],
  // HeyGen's own list. Its names fit the shared ones more or less closely, and what has no match is left out.
  [/heygen\/(heygen-)?voice/i, {only: {...same('angry', 'disgusted', 'excited', 'frustrated', 'happy', 'nervous', 'panicked', 'sad', 'sarcastic', 'surprised', 'bored', 'confident', 'curious', 'embarrassed', 'guilty', 'reassuring', 'serious', 'thoughtful', 'worried',
    'laughs', 'chuckles', 'giggles', 'clears throat', 'coughs', 'exhales', 'inhales', 'gasps', 'groans', 'grunts', 'pants', 'scoffs', 'screams', 'sighs', 'sneezes', 'sniffs', 'sobs', 'whimpers', 'yawns'),
    whispering: '[whispers]', shouting: '[shouts]', muttering: '[mutters]', stammering: '[stammers]', trembling: '[trembling voice]', crying: '[on the verge of tears]', fearful: '[scared]', tired: '[exhausted]', commanding: '[authoritative]', distressed: '[anxious]',
    hopeless: '[heartbroken]', disappointed: '[melancholic]', puzzled: '[confused]', sympathetic: '[tender]', indifferent: '[dismissive]', laughing: '[laughing while speaking]', 'laughing hysterically': '[belly laugh]', soft: '[softly]', quiet: '[quietly]', 'very quiet': '[barely audible]', loud: '[loudly]', 'very loud': '[booming]',
    slow: '[slowly]', 'very slow': '[slowly]', fast: '[quickly]', 'very fast': '[rushed]', hurried: '[rushed]', 'high pitch': '[high voice]', 'very high pitch': '[squeaky voice]', 'low pitch': '[low voice]', 'very low pitch': '[deep voice]', panting: '[breathless]',
    cries: '[sobs]', wails: '[sobs]', wheezing: '[wheezes]', 'exhales sharply': '[huffs]', 'inhales deeply': '[sharp intake of breath]', swallows: '[gulps]', 'clicks tongue': '[tsks]'}}, {}],
  [/qwen-audio-(3\.[01]|4)-tts(?!-next)/i, {only: {...same('sad', 'angry', 'excited', 'sarcastic', 'curious', 'bored', 'tired', 'serious', 'panicked', 'trembling', 'crying', 'shouting', 'giggles', 'clears throat'),
    ...laughs('[laughing]'), chuckles: '[laughing]', whispering: '[whispers]', surprised: '[amazed]', sympathetic: '[empathetic]', 'very slow': '[very slowly]', 'very fast': '[very fast]', gasps: '[gasp]', sighs: '[sighing]', coughs: '[cough]'}}, null],
  [/inworld\/realtime-tts-2(?!-flash)/i, {open: true, guide: 'inworld', names: INWORLD}, {names: INWORLD}],
  [/inworld\/inworld-tts-2(?!-flash)/i, {open: true, guide: 'inworld', names: INWORLD}, null],
  [/inworld\/(realtime|inworld)-tts-2-flash/i, {only: {...INWORLD, whispering: '', chuckles: '[chuckle]', giggles: '[giggle]', gasps: '[gasp]', pants: '[pant]', groans: '[groan]', grunts: '[grunt]', scoffs: '[scoff]', cries: '[cry]', sobs: '[sob]', wails: '[wail]', whimpers: '[whimper]', sniffs: '[sniff]', sneezes: '[sneeze]', swallows: '[swallow]', 'clicks tongue': '[tongue click]', 'smacks lips': '[lip smack]'}}, null],
  [/gemini-3\.8.*tts/i, {only: {...laughs('<laugh>'), giggles: '<giggle>', chuckles: '<chuckle>', sighs: '<sigh>', coughs: '<cough>', gasps: '<gasp>', groans: '<groan>', grunts: '<grunt>', sobs: '<sob>', cries: '<cry>', crying: '<cry>', whimpers: '<whimper>', screams: '<scream>', sneezes: '<sneeze>', yawns: '<yawn>', 'clears throat': '<throat-clearing>', 'clicks tongue': '<tsk>', inhales: '<breath>', 'inhales deeply': '<heavy breath>', exhales: '<exhales>', 'exhales sharply': '<exhales>', pants: '<pant>', panting: '<pant>', whispering: '<whispers>'}}],
  [/grok-tts|xai-tts/i, GROK],
  [/grok-voice-tts/i, GROK, null],
  [/orpheus/i, {only: {...laughs('<laugh>'), chuckles: '<chuckle>', giggles: '<chuckle>', sighs: '<sigh>', coughs: '<cough>', sniffs: '<sniffle>', groans: '<groan>', yawns: '<yawn>', gasps: '<gasp>'}}, null],
  [/chatterbox-turbo/i, {only: {...laughs('[laugh]'), chuckles: '[chuckle]', giggles: '[chuckle]', sighs: '[sigh]', coughs: '[cough]', sniffs: '[sniff]', groans: '[groan]', gasps: '[gasp]', 'clears throat': '[clear throat]'}}, null],
  [/minimax[-/]speech-2\.8/i, {only: {...laughs('(laughs)'), chuckles: '(chuckle)', giggles: '(chuckle)', coughs: '(coughs)', 'clears throat': '(clear-throat)', groans: '(groans)', pants: '(pant)', panting: '(pant)', inhales: '(inhale)', 'inhales deeply': '(inhale)', exhales: '(exhale)', 'exhales sharply': '(exhale)', gasps: '(gasps)', sniffs: '(sniffs)', sighs: '(sighs)', 'smacks lips': '(lip-smacking)', sneezes: '(sneezes)'}}],
  [/voxtral-mini-tts-3/i, {only: {...laughs('[laugh]'), 'laughing hysterically': '[laugh hard]', chuckles: '[chuckle]', sighs: '[sigh]', gasps: '[gasp]', sniffs: '[sniff]', coughs: '[cough]', yawns: '[yawn]', 'clears throat': '[throat clearing]', inhales: '[breath]', 'inhales deeply': '[breath]', exhales: '[breath]',
    ...Object.fromEntries(['angry', 'bored', 'confident', 'curious', 'disappointed', 'disgusted', 'excited', 'frustrated', 'happy', 'sad', 'sarcastic', 'surprised', 'tired'].map(x => [x, `[emotion=${x}]`])),
    nervous: '[emotion=anxious]', worried: '[emotion=anxious]', puzzled: '[emotion=confused]', thoughtful: '[emotion=reflective]', commanding: '[emotion=assertive]',
    slow: '[pace=slow]', 'very slow': '[pace=very-slow]', fast: '[pace=fast]', hurried: '[pace=fast]', 'very fast': '[pace=very-fast]'}}],
];
const entry = v => DIALECTS.find(([test]) => test.test(v.model)), dialect = v => entry(v)?.[1];
export const GUIDES = ['elevenlabs', 'fish-audio', 'inworld'];
export const usesTags = v => !!dialect(v);
function writerOf(d) {
  if (!d) return null;
  const write = tag => { const name = tag.slice(1, -1); return d.only ? d.only[name] || '' : d.names?.[name] || tag; };
  return Object.assign(write, {exact: !!d.exact, open: !!d.open, ipa: !!d.ipa});
}
// How this model writes "[sighs]", or '' when it cannot perform it.
export const tagWriter = v => writerOf(dialect(v));
// Whether the app once wrote tags for this model in another way.
export const rewritten = v => entry(v)?.length > 2;
export const readsIpa = v => !!dialect(v)?.ipa;
// Whether the model gets the direction beside the words. Without it, only the words and tags carry the performance.
// NanoGPT names it in a model's settings or description, which is read when the model is chosen and once a day after that.
const FOLLOWS = /seed-(speech|tts)|gemini.*tts|gpt-4o.*tts|qwen3-tts-(fast|value)|qwen-audio-3\.1-tts-plus/i;
export const directed = v => v.fields ? !!v.fields.instructions : v.type === 'openrouter' ? !!v.directs : v.type !== 'nano' || (v.directs ?? FOLLOWS.test(v.model));
// The tags out of `tags` that this model performs.
export function performed(v, tags, guides = {}) {
  const write = tagWriter(v), d = dialect(v), can = new Set(write ? [...tags].filter(write) : []);
  if (!d?.open) return Object.assign(can, {told: directed(v)});
  return Object.assign(can, {open: true, effects: !!d.effects, told: directed(v), listed: new Set(can), guide: guides[d.guide], has: hearable});
}
// A tag in free words: short, and something you can hear.
const UNHEARD = /\b(music|song|soundtrack|standing|sitting|walking|grinning|smiling|frowning|nodding|pacing|looking|staring|pointing)\b/;
export const hearable = tag => /^\[[a-z]+(?: [a-z]+){0,5}\]$/.test(tag) && tag.length <= 50 && !UNHEARD.test(tag);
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

// How many seconds a service asks to wait. It may send a number or a date.
const waitOf = x => { const n = x && (Number(x) || Math.ceil((Date.parse(x) - Date.now()) / 1000)); return n > 0 ? n : 0; };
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
    throw Object.assign(new HttpError(r.status, Number(x.code) || 0, x.error?.message || x.detail?.message || x.msg || x.message || ''), {wait: waitOf(r.headers.get('retry-after'))});
  }
  return r;
}

// `spent` hears once for every answer how much was used, also when it is empty or cannot be read. Null means the service did not say.
export async function chat(w, key, prompt, spent) {
  const r = await request(w.base + '/chat/completions', {key, timeout: 300000,
    // NanoGPT tells what a request really cost only when asked.
    body: {model: w.model, messages: [{role: 'user', content: prompt}], ...(w.type === 'nano' && {usage: {include: true}})}});
  let x;
  try { x = await r.json(); } catch (e) { await spent?.(null); throw e instanceof SyntaxError ? Object.assign(Error('The reply could not be read. Try again.'), {unreadable: true}) : e; }
  const text = x.choices?.[0]?.message?.content;
  await spent?.(x.usage || null);
  if (!text) throw Object.assign(Error('The model returned an empty reply. Try again, or use another model.'), {unreadable: true});
  return text;
}
// Every list below becomes the same shape: id, name, cost to show, price to sort by, and the facets to filter on.
const data = async (url, key) => (await (await request(url, {key})).json()).data || [];
const num = x => x == null || x === '' || !(Number(x) >= 0) ? null : Number(x);
export const dollars = n => '$' + (n >= .1 || !n ? n.toFixed(2) : String(Number(n.toPrecision(2))));
const TOKENS = ['Under $1', '$1 to $5', '$5 to $15', '$15 and up'], READS = ['Under 32K tokens', '32K to 128K', '128K to 1M', '1M and up'], CHARS = ['Under $0.02', '$0.02 to $0.05', '$0.05 and up'], COUNTS = ['Under 10', '10 to 50', '50 and up'];
// Ranges keep this order in the filters. Everything else is listed by how common it is.
export const BANDS = [...TOKENS, ...READS, ...CHARS, 'Priced another way', ...COUNTS];
const band = (n, edges, names) => n == null ? [] : [names[edges.filter(e => n >= e).length]];
const MAKERS = {gemini: 'Google', google: 'Google', openai: 'OpenAI', zhipu: 'Z.ai', 'z-ai': 'Z.ai', moonshot: 'Moonshot AI', moonshotai: 'Moonshot AI', 'x-ai': 'xAI', xai: 'xAI', doubao: 'ByteDance', bytedance: 'ByteDance',
  deepseek: 'DeepSeek', minimax: 'MiniMax', nvidia: 'NVIDIA', nanogpt: 'NanoGPT', 'mistral ai': 'Mistral', mistralai: 'Mistral', elevenlabs: 'ElevenLabs', 'meta-llama': 'Meta', ibm: 'IBM', inclusionai: 'inclusionAI', stepfun: 'StepFun', qwen: 'Alibaba', alibaba: 'Alibaba', heygen: 'HeyGen', openrouter: 'OpenRouter', 'resemble-ai': 'Resemble AI', 'kotoba-technologies': 'Kotoba', thinkingmachines: 'Thinking Machines', 'inference-net': 'Inference.net', rekaai: 'Reka', acestep: 'ACE-Step', 'bytedance seed': 'ByteDance', 'eva-unit-01': 'EVA'};
const maker = m => m ? MAKERS[m.toLowerCase()] || (/[A-Z]/.test(m.slice(1)) ? m : m.split(/[-_]/).map(w => w && w[0].toUpperCase() + w.slice(1)).join(' ')) : null;
const SKILLS = [['Reasoning', c => c.reasoning], ['Structured replies', c => c.structured_output], ['Reads images', c => c.vision], ['Reads PDFs', c => c.pdf_upload], ['Hears audio', c => c.audio_input], ['Watches video', c => c.video_input], ['Uses tools', c => c.tool_calling], ['Batch jobs', c => c.batch_api]];
function writer(m, {name, by, sent, received, plan, times = 1, single, skills = {}, reads, more = {}}) {
  const cost = plan ? times > 1 ? `Plan ×${times}` : 'Plan' : single != null ? dollars(single) : sent != null && received != null ? sent || received ? `${dollars(sent)} · ${dollars(received)}` : 'Free' : single === null ? 'Not listed' : 'Varies';
  const price = single ?? received;
  return {id: m.id, name, plan: !!plan, cost, sent, received: single ?? received, price: plan ? 0 : price ?? null, created: more.born === false || m.created === UNDATED ? 0 : m.created || 0, reads: reads || 0, facets: {
    Cost: plan != null ? [plan ? 'Plan' : cost === 'Free' ? 'Free' : 'Paid', ...plan && times > 1 ? [cost] : []] : [cost === 'Free' ? 'Free' : 'Paid'],
    'Price per million received': band(price ?? null, [1, 5, 15], TOKENS),
    Kind: more.kind || [], 'Content rules': more.rules || [], 'Good at': SKILLS.filter(([, test]) => test(skills)).map(([x]) => x),
    'Reads at once': band(reads || null, [32e3, 128e3, 1e6], READS), Maker: [maker(by)].filter(Boolean)}};
}
// What one request cost in dollars, or null when nobody can say. `rate` is the model's entry from the list above.
// A receipt counts for more than the list: a plan can run out. A receipt in Nano coins is not one in dollars.
export function chatCost(usage, rate) {
  const paid = usage?.currency === 'XNO' ? null : num(usage?.cost);
  if (paid != null) return paid;
  if (rate?.plan) return 0;
  const told = num(usage?.estimated_cost?.usd ?? usage?.estimated_cost?.total ?? usage?.estimated_cost);
  if (told != null) return told;
  if (rate?.received == null || num(usage?.prompt_tokens) == null && num(usage?.completion_tokens) == null) return null;
  // SpicyAPI lists only the price for text received. Text sent usually costs a fifth of that.
  return ((num(usage.prompt_tokens) || 0) * (rate.sent ?? rate.received / 5) + (num(usage.completion_tokens) || 0) * rate.received) / 1e6;
}
// How capable each writer model is, from 0 to 100, and when it came out, for services that leave that out.
// OpenRouter publishes the Artificial Analysis Intelligence Index for current models.
// Others are placed by their Design Arena rating, which follows the index closely.
const scoreName = id => id.toLowerCase().replace(/^tee\//, '').replace(/(:.*|\/chat|-(it|instruct|preview|latest|thinking|reasoning|\d{6,8}|\d{4}-\d\d-\d\d))+$/, '');
const squash = s => s.replace(/[^a-z0-9]/g, '');
export async function scores() {
  const list = await data('https://openrouter.ai/api/v1/models'), out = {}, born = {}, both = [], rest = [];
  for (const m of list) {
    const b = m.benchmarks || {}, index = num(b.artificial_analysis?.intelligence_index), arena = (b.design_arena || []).filter(x => x.arena === 'models' && x.elo), elo = arena.length > 2 ? arena.reduce((n, x) => n + x.elo, 0) / arena.length : null;
    const name = squash(scoreName(m.id).split('/').pop());
    if (m.created) born[name] = Math.min(born[name] || Infinity, m.created);
    if (index != null) { out[name] = [Math.max(Math.round(index), out[name]?.[0] || 0), 1]; if (elo) both.push([elo, index]); } else if (elo) rest.push([name, elo]);
  }
  if (both.length > 9) {
    const mean = i => both.reduce((n, x) => n + x[i], 0) / both.length, mx = mean(0), my = mean(1);
    const slope = both.reduce((n, [x, y]) => n + (x - mx) * (y - my), 0) / both.reduce((n, [x]) => n + (x - mx) ** 2, 0);
    for (const [name, elo] of rest) out[name] ??= [Math.max(1, Math.round(my + slope * (elo - mx))), 0];
  }
  return {all: out, born};
}
// Returns [score, whether it was measured], or null. Some services leave the maker out of the name.
export const scoreOf = (id, all) => { const [by, ...rest] = scoreName(id).split('/'), name = squash(rest.pop() || by); return all[name] || all[squash(by) + name] || null; };
// When a service says a model came out. NanoGPT gives its voice and sound models the time of the request, and SpicyAPI gives the last update, so neither counts.
const UNDATED = 1704067200;
const usable = m => m.available !== false && m.enabled !== false;
const RULES = {unrestricted: 'Unrestricted', borderline: 'Borderline', softened: 'Softened', filtered: 'Filtered'};
export async function writerModels(w, key) {
  if (w.type === 'nano') {
    // A few subscription models are missing from the main list.
    const [all, extra] = await Promise.all([data(w.base + '/models?detailed=true', key), data(w.base.replace('/api/v1', '/api/subscription/v1') + '/models?detailed=true', key).catch(() => [])]);
    const ids = new Set(all.map(m => m.id));
    return [...all, ...extra.filter(m => !ids.has(m.id)).map(m => ({...m, subscription: {included: true}}))].filter(usable).map(m => {
      const p = m.pricing || {}, sent = num(p.prompt), received = num(p.completion);
      // A few are priced per request or by kind of input, and have no token price.
      return writer(m, {name: m.name, by: m.owned_by, sent: sent || null, received: received || null, plan: !!m.subscription?.included, times: m.subscription?.inputTokenMultiplier, skills: m.capabilities, reads: m.context_length,
        more: {kind: [m.category && m.category !== 'More' && m.category.replace(' models', ''), m.open_weights && 'Open weights'].filter(Boolean)}});
    });
  }
  if (w.type === 'spicy') {
    const [list, shop] = await Promise.all([data(w.base + '/models', key), request(SPICY + '/api/v1/models?task=chat&limit=1000', {key}).then(r => r.json()).then(x => x.data.items)]);
    const info = new Map(shop.map(m => [m.model, m]));
    return list.filter(m => m.task === 'chat' && usable(info.get(m.id) || {})).map(m => {
      const s = info.get(m.id) || {}, p = s.startingPrice, has = x => m.supported_parameters?.includes(x);
      return writer(m, {name: s.familyDisplayName, by: s.provider || m.owned_by, single: p?.unit === 'per_1k_tokens' && Number(p.price) ? Number(p.price) * 1000 : null, reads: m.context_length,
        skills: {reasoning: has('reasoning_effort'), structured_output: has('response_format'), tool_calling: has('tools')}, more: {born: false, rules: [RULES[s.policyTier]].filter(Boolean)}});
    });
  }
  const list = await data(w.base + '/models', key);
  if (w.type !== 'openrouter') return list.map(m => ({id: m.id, created: m.created || 0, facets: {}}));
  return list.filter(m => m.architecture?.output_modalities?.includes('text')).map(m => {
    const p = m.pricing || {}, sees = x => m.architecture.input_modalities?.includes(x), has = x => m.supported_parameters?.includes(x), million = x => num(x) == null ? null : num(x) * 1e6;
    const [by, name] = m.name?.includes(': ') ? m.name.split(/: (.*)/) : [m.id.split('/')[0].replace('~', ''), m.name];
    return writer(m, {name, by, sent: million(p.prompt), received: million(p.completion), reads: m.context_length, more: {kind: m.is_open_weight ? ['Open weights'] : []},
      skills: {reasoning: has('reasoning'), structured_output: has('structured_outputs'), tool_calling: has('tools'), vision: sees('image'), pdf_upload: sees('file'), audio_input: sees('audio'), video_input: sees('video')}});
  });
}
// In English a byte is a character.
const perThousand = p => p?.per_thousand_chars || p?.per_thousand_utf8_bytes || null;
// NanoGPT lists music and effects next to speech. Keep speech models that have voices and fit our longest line.
async function nanoVoices(v, key) {
  return (await data(v.base + '/audio-models?type=tts&detailed=true', key)).filter(m => usable(m) && m.supported_parameters?.voices?.length && (m.supported_parameters.max_chars || 1000) >= 1000);
}
// Voice prices come per 1,000 characters where possible. Anything else names its unit.
function speaker(id, {name, by, unit, price, free, voices, created, more = []}) {
  const p = num(price) || null, chars = unit === 'per_1k_characters';
  return {id, name, created: created || 0, count: voices || 0, price: free ? 0 : chars ? p : null, cost: free ? 'Free' : p == null ? '' : chars ? dollars(p) : unit === 'per_second' ? `${dollars(p * 60)} a minute` : unit === 'per_1k_tokens' ? `${dollars(p * 1000)} per 1M tokens` : `${dollars(p)} a line`, facets: {
    'Price per 1,000 characters': chars ? band(p, [.02, .05], CHARS) : p ? ['Priced another way'] : [],
    Voices: band(voices ?? null, [10, 50], COUNTS), 'Good at': more, Maker: [maker(by)].filter(Boolean)}};
}
export async function voiceModels(v, key) {
  if (v.type === 'openrouter') return (await data(v.base + '/models?output_modalities=speech', key)).map(m => {
    // Models billed by the character list that as the price of text sent. The others count tokens of audio.
    const p = m.pricing || {}, sent = num(p.prompt), made = num(p.completion), [by, name] = m.name?.includes(': ') ? m.name.split(/: (.*)/) : [m.id.split('/')[0], m.name];
    return speaker(m.id, {name, by, unit: made > 1e-4 ? 'per_second' : made ? 'per_1k_tokens' : 'per_1k_characters', price: made > 1e-4 ? made : made ? made * 1000 : sent == null ? null : sent * 1000, free: sent === 0 && made === 0, voices: m.supported_voices?.length || null, created: m.created, more: [usesTags({model: m.id}) && 'Performance tags'].filter(Boolean)});
  });
  if (v.type === 'nano') return (await nanoVoices(v, key)).map(m => {
    const p = m.pricing || {}, perK = perThousand(p), [unit, price] = perK ? ['per_1k_characters', perK] : p.per_second ? ['per_second', p.per_second]  : p.completion ? ['per_1k_tokens', p.completion / 1000] : ['per_request', p.per_generation], c = m.capabilities || {};
    return speaker(m.id, {name: m.name, by: m.owned_by, unit, price, voices: m.supported_parameters.voices.length, more: [usesTags({model: m.id}) && 'Performance tags', c.voice_cloning && 'Voice cloning'].filter(Boolean)});
  });
  if (v.type !== 'spicy') return (await writerModels({...v, type: 'custom'}, key)).filter(m => /tts|speech|voice|audio/i.test(m.id));
  const x = await (await request(v.base + '/models?task=text-to-speech&limit=1000', {key})).json();
  return x.data.items.filter(usable).map(m => speaker(m.model, {name: m.familyDisplayName, by: m.provider, ...m.startingPrice, more: [usesTags(m) && 'Performance tags', m.badges?.includes('reference_input') && 'Voice cloning'].filter(Boolean)}));
}
// Services label voices as "Emily (female, English)" or "Ara · female · multilingual". Without a label the ID is all there is.
// ElevenLabs' voices, as its own voice list describes them: sex, accent, age, sound. Services pass on little more than the name.
const ELEVEN_VOICES = {
  adam: ['Male', 'American', 'Middle-aged', 'Bright tenor, brash and dominant'], alice: ['Female', 'British', 'Middle-aged', 'Clear, friendly and engaging'],
  bella: ['Female', 'American', 'Middle-aged', 'Warm, bright and polished'], bill: ['Male', 'American', 'Older', 'Wise, friendly and comforting'],
  brian: ['Male', 'American', 'Middle-aged', 'Deep, resonant and comforting'], callum: ['Male', 'American', 'Middle-aged', 'Husky and gravelly, with an unsettling edge'],
  charlie: ['Male', 'Australian', 'Young', 'Deep, confident and energetic'], chris: ['Male', 'American', 'Middle-aged', 'Charming, natural and down-to-earth'],
  daniel: ['Male', 'British', 'Middle-aged', 'Strong, steady and formal'], eric: ['Male', 'American', 'Middle-aged', 'Smooth, trustworthy tenor'],
  george: ['Male', 'British', 'Middle-aged', 'Warm, captivating storyteller'], harry: ['Male', 'American', 'Young', 'Rough, fierce warrior'],
  jessica: ['Female', 'American', 'Young', 'Playful, bright and warm'], laura: ['Female', 'American', 'Young', 'Sunny, sassy and quirky'],
  liam: ['Male', 'American', 'Young', 'Energetic, warm and confident'], lily: ['Female', 'British', 'Middle-aged', 'Velvety, warm and confident'],
  matilda: ['Female', 'American', 'Middle-aged', 'Pleasing alto, upbeat and professional'], river: ['Neutral', 'American', 'Middle-aged', 'Relaxed, calm and neutral'],
  roger: ['Male', 'American', 'Middle-aged', 'Laid-back, casual and resonant'], sarah: ['Female', 'American', 'Young', 'Mature, reassuring and confident'],
  will: ['Male', 'American', 'Young', 'Relaxed, laid-back optimist'],
};
// Only where NanoGPT says any ElevenLabs voice ID will do.
const takesAny = m => /eleven/i.test(m.id) && /custom (elevenlabs )?voice id/i.test(m.description || '');
// Where a voice you saved can speak. One voice ID works in several models of its maker only where the service says so, and otherwise in its own model.
export const voiceHome = v => v.base + ' ' + (v.any ? 'elevenlabs' : v.type !== 'nano' ? v.model : /^minimax/i.test(v.model) ? 'minimax' : /^inworld-tts-1\.5/i.test(v.model) ? 'inworld-tts-1.5' : v.model);
export const voiceFits = (x, v) => x.home === voiceHome(v) || x.home === v.base + ' ' + v.model || x.made === v.base + ' ' + v.model;
// Services that name every voice a model knows are likely to turn down any other.
export const ownVoicesOnly = v => !!v.voices?.length && (['spicy', 'openrouter', 'openai'].includes(v.type) || v.type === 'nano' && /eleven/i.test(v.model) && !v.any);
// ElevenLabs' Voice Library, which its own API searches. Voices found there speak wherever a service takes any ElevenLabs voice ID.
export const LIBRARY = 'https://api.elevenlabs.io/v1';
// What it can be filtered by, as [value it knows, name to show]. One of each, as it takes no more.
export const LIBRARY_FILTERS = {
  gender: ['Voice', [['female', 'Female'], ['male', 'Male'], ['neutral', 'Neutral']]],
  age: ['Age', [['young', 'Young'], ['middle_aged', 'Middle-aged'], ['old', 'Older']]],
  use_cases: ['Made for', [['narrative_story', 'Storytelling'], ['characters_animation', 'Characters'], ['conversational', 'Conversation'], ['informative_educational', 'Teaching'], ['entertainment_tv', 'Entertainment'], ['social_media', 'Social media'], ['advertisement', 'Advertising']]],
  descriptives: ['Character', ['calm', 'casual', 'confident', 'deep', 'gentle', 'husky', 'intense', 'mature', 'pleasant', 'raspy', 'relaxed', 'soft', 'upbeat'].map(x => [x, x[0].toUpperCase() + x.slice(1)])],
  accent: ['Accent', [['american', 'American'], ['british', 'British'], ['australian', 'Australian'], ['irish', 'Irish'], ['scottish', 'Scottish'], ['canadian', 'Canadian'], ['indian', 'Indian'], ['south african', 'South African'], ['nigerian', 'Nigerian'], ['jamaican', 'Jamaican'], ['us southern', 'US Southern'], ['us midwest', 'US Midwest'], ['african american', 'African American']]],
  language: ['Language', ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'sv', 'tr', 'ru', 'uk', 'ar', 'hi', 'ja', 'ko', 'zh'].map(x => [x, new Intl.DisplayNames('en', {type: 'language'}).of(x)])],
};
export const LIBRARY_SORTS = {usage_character_count_1y: 'Most used', trending: 'Trending', created_date: 'Newest'};
const titled = x => String(x || '').replace(/_/g, ' ').trim().split(/\s+/).filter(Boolean).map(w => w === 'us' ? 'US' : w[0].toUpperCase() + w.slice(1)).join(' ');
// One page of voices. Those with a price of their own or a live check are left out, as other services may not be able to use them.
export async function searchLibrary(key, {search = '', sort = 'usage_character_count_1y', filters = {}, page = 0}) {
  const q = new URLSearchParams({page_size: 30, page, sort, include_custom_rates: false, include_live_moderated: false});
  if (search) q.set('search', search);
  for (const [k, v] of Object.entries(filters)) if (v && Object.hasOwn(LIBRARY_FILTERS, k)) q.set(k, v);
  const x = await (await request(`${LIBRARY}/shared-voices?${q}`, {headers: {'xi-api-key': key}})).json();
  return {total: x.total_count || 0, more: !!x.has_more, voices: (x.voices || []).filter(v => v.voice_id && v.name).map(v => {
    const about = (v.description || '').replace(/\s+/g, ' ').trim(), age = LIBRARY_FILTERS.age[1].find(a => a[0] === v.age)?.[1];
    // "Harcourt - Distinguished British" is a name and a few words about it.
    const [, name, tail] = v.name.trim().match(/^(.+?)(?:\s+[-–—|:]\s*(.*))?$/);
    const known = new Set([age, titled(v.age)]), words = [tail, titled(v.descriptive)].filter(w => w && !known.has(w) && known.add(w)).join('. '), all = [words, about].filter(Boolean).join('. ');
    return {id: v.voice_id, name: name.slice(0, 40), sex: /^(female|male|neutral)$/i.test(v.gender || '') ? titled(v.gender.toLowerCase()) : '', age: age || titled(v.age), accent: /^standard$/i.test(v.accent || '') ? '' : titled(v.accent),
      note: all.length > 200 ? all.slice(0, 199).replace(/[\s.,;:]+[^\s]*$/, '') + '…' : all, preview: /^https:\/\//.test(v.preview_url || '') ? v.preview_url : ''};
  })};
}
// Never with a key: the clips lie on another server.
export const previewClip = async url => (await request(url, {})).arrayBuffer();
// The voices ElevenLabs offers in place of its old default ones, which it retired at the end of 2026. They go by ID.
// Callum's is left out: the ID ElevenLabs published for it does not exist.
const ELEVEN_NEW = {
  '8dEUmyPMdDdK91vboYih': ['Sawyer', 'Male', 'American', 'Middle-aged', 'Midnight storyteller'], '6WwXjDDEMyNmFG95zycZ': ['Eldrin', 'Male', 'British', 'Middle-aged', 'Crisp baritone'],
  gOupLcAkjEnguROwi4oS: ['Darian', 'Male', 'American', 'Middle-aged', 'Warm, grounded storyteller'], FrS6cKLB1wg4WYgPa9GW: ['Wyatt', 'Male', 'American', 'Middle-aged', 'Seasoned mentor'],
  '10NkTYmU7tSz3Kkl3Lex': ['Kaelen', 'Male', 'American', 'Middle-aged', 'Amateur warrior'], fnYMz3F5gMEDGMWcH1ex: ['Finley', 'Male', 'British', 'Older', 'Articulate anchor'],
  jSuBIjxMKhqIfb0wCK1F: ['Baxter', 'Male', 'Australian', 'Young', 'Dry and calm'], ktkP7Nsj67dw2zcplQYt: ['Lawrence', 'Male', 'American', 'Young', 'Bright and informative'],
  '7QN34D2r3hCNwbOYIeK0': ['Warren', 'Male', 'American', 'Young', 'Effortless and cool'], l7kNoIfnJKPg7779LI2t: ['Eddie', 'Male', 'American', 'Young', 'Natural and helpful'],
  AaOhDHYJ1XLZk74lXhdE: ['Caleb', 'Male', 'American', 'Young', 'Trusted guide'], '22N9cF8z0o7y23njdyaY': ['Florence', 'Female', 'British', 'Middle-aged', 'Atmospheric storyteller'],
  OZ0L6eISlOejga3XjDFt: ['Talia', 'Female', 'American', 'Middle-aged', 'Warm, soft guide'], WQP7cQUF5aAS6Axh5yaa: ['Elara', 'Female', 'American', 'Middle-aged', 'Crisp, professional narrator'],
  dvbL7qkNGZY1IqPGZAjM: ['Elowen', 'Female', 'American', 'Middle-aged', 'Upbeat, modern narrator'], BFd5oBc2DDna33pSi4Gf: ['Alicia', 'Female', 'British', 'Middle-aged', 'Polished global anchor'],
  QtY3JBOUKEB5xzrRfOKc: ['Maisie', 'Female', 'American', 'Young', 'Friendly, casual neighbor'], g7LVvkPWALzPxOQbF6OE: ['Jade', 'Female', 'American', 'Young', 'Upbeat and natural'],
};
// Raised when voices are added here, so phones look at the list again at once instead of the next day.
export const LISTED = 3;
export function voiceInfo(id, label, model = '') {
  const own = /eleven/i.test(model) && ELEVEN_NEW[id];
  if (own) return {id, name: own[0], sex: own[1], accent: own[2], age: own[3], note: own[4]};
  const x = heardAs(id, label), known = /eleven/i.test(model) && ELEVEN_VOICES[id.toLowerCase()];
  return known ? {...x, sex: x.sex || known[0], accent: x.accent || known[1], age: known[2], note: known[3]} : x;
}
function heardAs(id, label) {
  const [name, ...rest] = (label || id.replace(/_+/g, ' ')).split(/\s*[·(),]\s*/).filter(Boolean), sex = rest.find(x => /^(fe)?male$/i.test(x));
  return {id, name: name ? name[0].toUpperCase() + name.slice(1) : id, sex: sex && sex[0].toUpperCase() + sex.slice(1).toLowerCase(), accent: rest.find(x => x !== sex && !/^(multilingual|default)$/i.test(x))};
}
// OpenAI has no list of its voices. The older models know fewer of them.
const OPENAI = ['alloy', 'ash', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'], OPENAI_NEW = ['ballad', 'cedar', 'marin', 'verse'];
// SpicyAPI and NanoGPT publish what each model accepts, including its voices.
export async function describe(v, key) {
  if (v.type === 'openrouter') {
    const all = await data(v.base + '/audio/speech/models', key), m = all.find(x => x.id === v.model), has = m?.output_modalities?.find(x => x.type === 'speech')?.supported_parameters;
    if (!has) throw Error('OpenRouter has no voice model with that name.');
    const p = (await voiceModels(v, key).catch(() => [])).find(x => x.id === v.model), formats = has.response_format?.values || [];
    return {voices: has.voice?.values || [], names: null, fields: null, rate: p?.price || null, flat: null, free: p?.cost === 'Free', format: ['wav', 'mp3', 'pcm'].find(x => formats.includes(x)) || 'mp3', directs: !!has.instructions};
  }
  if (!['spicy', 'nano'].includes(v.type)) return {fields: null, rate: null, flat: null, names: null, voices: v.type !== 'openai' ? [] : /^tts-1/.test(v.model) ? OPENAI : [...OPENAI, ...OPENAI_NEW].sort()};
  if (v.type === 'nano') {
    const m = (await nanoVoices(v, key)).find(x => x.id === v.model), p = m?.supported_parameters;
    if (!m) throw Error('NanoGPT has no voice model with that name.');
    const formats = [p.response_format?.values, p.output_formats].flat();
    const any = takesAny(m), more = any ? Object.keys(ELEVEN_NEW).filter(id => !p.voices.includes(id)) : [];
    return {voices: [...p.voices, ...more], any, names: null, fields: null, rate: perThousand(m.pricing), flat: m.pricing?.per_generation || null, directs: 'instructions' in p || /\binstructions?\b|via prompt/i.test(m.description || '') || FOLLOWS.test(v.model), wav: formats.includes('wav') || /^(tts-1|gpt-4o-mini-tts)/.test(m.id)};
  }
  const x = await (await request(`${v.base}/models/${v.model}`, {key})).json(), p = x.data.inputSchema.properties;
  return {voices: p.voice_id?.enum || [], names: p.voice_id?.['x-ui']?.enum_labels || null, rate: null, flat: null, fields: {voice_id: !!p.voice_id, instructions: !!p.instructions, wav: !!p.output_format?.enum?.includes('wav')}};
}

export function takeRequest(v, book, row, write = tagWriter(v), before = false) {
  const role = book.roles.find(r => r.name === row.role), voice = role?.voice_id;
  const text = spokenText(row, book.pronunciation, write, book.ipa, before);
  const instructions = (row.instructions || role?.notes || 'Read naturally.').slice(0, 1000);
  if (v.type === 'nano') return {model: v.model, voice, input: text, instructions, ...(v.wav && {response_format: 'wav'})};
  if (v.type === 'openrouter') return {model: v.model, voice, input: text, ...(v.directs && {instructions}), response_format: v.format};
  if (v.type !== 'spicy') return {model: v.model, voice, input: text, instructions, response_format: 'wav'};
  const f = v.fields || {voice_id: true, instructions: true, wav: true};
  return {model: v.model, input: {text, ...(f.voice_id && {voice_id: voice}),
    ...(f.instructions && {instructions}), ...(f.wav && {output_format: 'wav'})}};
}
// The key a take had before other models than Seed got their tags: the same words without them. Null when nothing changed.
export function plainKey(v, book, row) {
  const write = tagWriter(v);
  if (!write || write.exact) return null;
  const key = JSON.stringify([v.base, takeRequest(v, book, row, null, true), row.version]);
  return key !== takeKey(v, book, row) ? key : null;
}
// Every key a take can have from earlier versions: before the author's own brackets were read aloud, and before this model got the tags it has now.
// `omitted` says that words in brackets were left out of the recording.
export function olderKeys(v, book, row) {
  const own = ownBrackets(row.source).size > 0, writers = [tagWriter(v), ...rewritten(v) ? [writerOf(entry(v)[2])] : []], now = takeKey(v, book, row), found = new Map();
  for (const write of writers) for (const before of own ? [false, true] : [false]) {
    const key = JSON.stringify([v.base, takeRequest(v, book, row, write, before), row.version]);
    if (key !== now && !found.has(key)) found.set(key, {key, omitted: before});
  }
  return [...found.values()];
}
// Changing anything a voice hears gives the take a new key. Old audio stays available.
export const takeKey = (v, book, row) => JSON.stringify([v.base, takeRequest(v, book, row), row.version]);

// From the listed price per 1,000 characters or per line, for services that give no quote.
export const estimate = (v, req) => req.input.length / 1000 * (v.rate || 0) + (v.flat || 0);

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

// What became of a purchase decides what happens next, for lines, auditions and sounds alike: a live one is picked up, a finished one is
// downloaded again, and one that ended without audio is priced anew. One that was never confirmed is kept as `lost`, so you are asked first.
const OVER = ['failed', 'expired', 'cancelled', 'canceled'];
const startOver = job => { for (const k of Object.keys(job)) delete job[k]; };
// save(job) must finish writing before each paid step, so an interrupted take is resumed and not bought twice.
export async function quote(v, key, req, job, save) {
  if (OVER.includes(job.state)) startOver(job);
  if (job.taskId) return 0;
  if (job.pending) {
    if (Date.now() - job.at <= 23 * 3600e3) return job.max;
    const lost = job.at;
    startOver(job);
    job.lost = lost;
  }
  if (job.until > Date.now() + 30000) return job.max;
  const q = await spicy(v, key, 'quote', req);
  if (q.currency !== 'USD' || !q.quoteId) throw Error('Unexpected price quote. Nothing was submitted.');
  Object.assign(job, {quoteId: q.quoteId, price: q.estimatedCost, max: amount(q.maxCharge ?? q.estimatedCost),
    until: Date.parse(q.expiresAt), idem: crypto.randomUUID()});
  await save(job);
  return job.max;
}
// Bare samples get the header that makes them a WAV file.
function wavOf(pcm, rate) {
  const b = new DataView(new ArrayBuffer(44)), word = (at, t) => [...t].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0))), n = pcm.byteLength;
  word(0, 'RIFF'); b.setUint32(4, 36 + n, true); word(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); word(36, 'data'); b.setUint32(40, n, true);
  return new Blob([b, pcm]).arrayBuffer();
}
const gone = v => Error(`The finished ${v.picture ? 'picture' : 'audio'} is no longer there to download. Make it again to get a new one.`), missing = e => [403, 404, 410].includes(e.status) || e.code === 404;
export async function render(v, key, req, job, save) {
  if (v.type !== 'spicy') {
    // Paid for already: only the download is left.
    if (job.link) try { return await (await request(job.link, {})).arrayBuffer(); } catch (e) {
      e.link = job.link;
      // Only an answer that says so means it is gone. A slow, busy or broken connection is worth another try.
      if (![400, 401, 403, 404, 410].includes(e.status)) throw e;
      delete job.link; await save(job);
      throw gone(v);
    }
    // Noted before it goes out. An answer clears it, so a request that was cut off is never repeated without asking.
    Object.assign(job, {sent: Date.now()}); await save(job);
    let r;
    try { r = await request((v.root || v.base) + (v.path || '/audio/speech'), {...(v.auth ? {headers: {[v.auth]: key}} : {key}), body: req, timeout: v.picture ? 300000 : 180000}); }
    catch (e) { if (e instanceof HttpError && ![502, 504, 524].includes(e.status)) { delete job.sent; await save(job); } throw e; }
    const kind = r.headers.get('content-type') || '';
    if (/pcm/.test(kind) || req.response_format === 'pcm' && !/json/.test(kind)) return wavOf(await r.arrayBuffer(), Number(kind.match(/rate=(\d+)/)?.[1]) || (/heygen/i.test(v.model) ? 44100 : 24000));
    if (!/json/.test(kind)) return r.arrayBuffer();
    // Some models answer with a link instead of the audio itself. Pictures come inside the reply or as a link.
    const x = await r.json(), inside = x.candidates?.[0]?.content?.parts?.find(y => y.inlineData && !y.thought), made = inside ? {b64_json: inside.inlineData.data} : v.picture ? x.data?.[0] || {} : x, url = made.audioUrl || made.url;
    if (v.picture) { const paid = num(x.usage?.cost ?? x.cost); if (paid != null) job.cost = paid; }
    if (made.b64_json) return Uint8Array.from(atob(made.b64_json.replace(/^data:[^,]*,/, '')), c => c.charCodeAt(0)).buffer;
    if (!url?.startsWith('https://')) { delete job.sent; await save(job); throw Error(x.error?.message || (v.picture ? 'No picture came back. Try again, or use another model.' : 'No audio came back. Try another voice model.')); }
    Object.assign(job, {link: url}); await save(job);
    try { return await (await request(url, {})).arrayBuffer(); }
    catch (e) { e.link = url; throw e; }
  }
  // One that failed is over, and trying again is a new purchase.
  if (OVER.includes(job.state)) startOver(job);
  if (!job.taskId) {
    await quote(v, key, req, job, save);
    if (!job.pending) { Object.assign(job, {pending: true, at: Date.now()}); await save(job); }
    let x;
    try { x = await spicy(v, key, 'createTask', {...job.req || req, quoteId: job.quoteId, expectedCost: job.price}, job.idem); }
    catch (e) {
      if (e.code === 40901) { Object.assign(job, {pending: false, until: 0}); delete job.req; await save(job); }
      throw e;
    }
    if (!x.taskId) throw Error('No task ID came back. Try again to resume this same submission.');
    Object.assign(job, {taskId: x.taskId, pending: false});
    delete job.lost;
    await save(job);
  }
  for (let i = 0; i < 150; i++) {
    let x;
    try { x = await spicy(v, key, 'recordInfo?taskId=' + encodeURIComponent(job.taskId)); }
    // Being refused does not mean it is gone, so what was paid for is kept.
    catch (e) { if (e.status === 403 || !missing(e)) throw e; startOver(job); await save(job); throw Error('SpicyAPI no longer knows this one. Try again to get a new price.'); }
    Object.assign(job, {state: x.state, cost: x.cost, settled: x.settled});
    await save(job);
    if (OVER.includes(x.state)) throw Error(`SpicyAPI says this one ${x.state === 'failed' ? 'failed' : x.state === 'expired' ? 'expired' : 'was cancelled'}. Try again to get a new price.`);
    if (x.state === 'succeeded') {
      const url = x.output?.assets?.[0]?.url;
      if (!url?.startsWith('https://')) throw Error(`No ${v.picture ? 'picture' : 'audio'} link came back. Try again.`);
      try { return await (await request(url, {})).arrayBuffer(); }
      catch (e) {
        if (missing(e)) { startOver(job); await save(job); throw gone(v); }
        e.link = url; throw e;
      }
    }
    await new Promise(r => setTimeout(r, Math.min(2000 + i * 500, 6000)));
  }
  throw Error('Still waiting for SpicyAPI. Try again to keep checking. You will not be charged twice.');
}

// ---------- sounds from a description ----------
// Every model that turns words into a sound or into music without singing. Each entry holds what it costs, how long it can run and what it accepts.
const CANNOT = /cover|extend|inpaint|video-to|music-to-music|lyrics|podcast|speech|(?:generate|to)[-/]song|midi|remix|recognize|describe/i, SINGS = /from (structured|supplied) lyrics|and (required |structured )?(custom )?lyrics|required .*lyrics/i;
function sounder(s, {by}) {
  const cost = s.each != null ? `${dollars(s.each)} each` : s.every ? `${dollars(s.second * s.every)} a minute` : s.second != null ? `${dollars(s.second * 60)} a minute` : '';
  return {id: s.model, name: s.name, created: 0, cost, price: soundCost(s, 30), makes: s.effects ? 'Effects and backgrounds' : 'Music', spec: s, facets: {
    Makes: [s.effects ? 'Effects and backgrounds' : 'Music'], 'Good at': [s.loop && 'Seamless loops', s.max && 'You set the length'].filter(Boolean),
    Longest: s.max ? [s.max > 60 ? 'Over a minute' : 'Up to a minute'] : [], Maker: [maker(by)].filter(Boolean)}};
}
// Seed Audio takes its timing inside the words.
const timed = id => /seed-audio/i.test(id) ? {timed: true, min: 3, max: 45} : {};
function nanoSound(v, m) {
  const p = m.supported_parameters || {}, c = m.pricing || {}, min = num(p.min_duration ?? p.duration?.min ?? p.duration_seconds?.min), max = num(p.max_duration ?? p.duration?.max), least = num(c.minimum);
  const second = num(c.per_second) || num(c.per_billing_interval) / (num(c.billing_interval_seconds) || 60) || null;
  return {...v, model: m.id, name: m.name || m.id, effects: m.category !== 'audio_music' || /sfx|sound-effects/i.test(m.id), chars: num(p.max_chars) || num(p.prompt?.max_length) || 1000,
    ...(second ? {second, least: least || 0, ...(c.per_billing_interval && {every: num(c.billing_interval_seconds) || 60})} : {each: num(c.per_generation) ?? least ?? num(c.default_prepaid_ceiling)}),
    ...(max && {min: min || 1, max, field: 'duration', seconds: !!p.duration_seconds}), loop: !!p.loop, follow: !!p.prompt_influence, ...((p.num_samples || p.sample_count_parameter) && {fixed: {num_samples: 1}}), ...timed(m.id)};
}
function spicySound(v, m) {
  const p = m.inputSchema?.properties || {}, price = num(m.startingPrice?.price), long = p.duration_seconds, name = m.familyDisplayName || m.model;
  return {...v, model: m.model, name, effects: /effects|seed-audio/i.test(m.model), chars: p.prompt?.maxLength || 1000, ...(m.startingPrice?.unit === 'per_second' ? {second: price, least: 0} : {each: price}),
    ...(long && {min: long.minimum || 1, max: long.maximum || 30, field: 'duration_seconds'}), loop: !!p.loop, follow: !!p.prompt_influence,
    fixed: {...(p.instrumental && {instrumental: true}), ...(p.output_format?.enum?.includes('mp3') && {output_format: 'mp3'})}, ...timed(m.model)};
}
const nanoSounds = async (v, key) => (await data(v.base + '/audio-models?detailed=true', key)).filter(m => usable(m) && (m.capabilities?.text_to_audio || m.capabilities?.text_to_music) && !CANNOT.test(m.id) && !SINGS.test(m.description || '') && !needsMore(m));
const needsMore = m => (m.supported_parameters?.required || []).some(x => x !== 'prompt' && x !== 'input');
export async function soundModels({type, base}, key) {
  const v = {type, base};
  if (type === 'nano') return (await nanoSounds(v, key)).map(m => sounder(nanoSound(v, m), {by: m.owned_by}));
  const {items} = (await (await request(base + '/models?task=text-to-audio&limit=1000', {key})).json()).data;
  // The list leaves out what each model accepts, so the choice of length shows once you pick one.
  return items.filter(usable).map(m => sounder(spicySound(v, m), {by: m.provider}));
}
// The chosen model as it is today: its price, its limits and its fields.
export async function describeSound({type, base, model}, key) {
  const v = {type, base}, gone = () => Object.assign(Error(`${type === 'nano' ? 'NanoGPT' : 'SpicyAPI'} no longer offers this sound model. Choose another one.`), {gone: true});
  if (type === 'nano') { const m = (await nanoSounds(v, key)).find(m => m.id === model); if (!m) throw gone(); return nanoSound(v, m); }
  const m = (await (await request(`${base}/models/${model}`, {key}).catch(e => { throw e.status === 404 ? gone() : e; })).json()).data;
  if (!usable(m)) throw gone();
  return spicySound(v, {...m, model});
}
export const soundLengths = (s, effect) => !s.max ? [] : [...new Set([...effect ? [.5, 1, 2, 3, 5, 10, 20] : [10, 15, 20, 30, 45, 60, 120], ...effect && s.min > 20 || !effect && s.max < 10 ? [s.min] : []])].filter(n => n >= s.min && n <= s.max);
export const usualLength = (s, effect) => soundLengths(s, effect).reduce((a, b) => Math.abs(b - (effect ? 3 : 30)) < Math.abs(a - (effect ? 3 : 30)) ? b : a, 1e9) % 1e9;
// What a sound costs by the listed price, or null where there is none.
export const soundCost = (s, seconds) => s.each ?? (s.second == null ? null : Math.max(s.least || 0, s.second * (s.every ? Math.ceil(seconds / s.every) * s.every : Math.max(1, Math.ceil(seconds)))));
// `follow` is how closely a model keeps to the words, from 0 to 1, where it can be set.
export function soundRequest(s, text, effect, seconds, follow) {
  const what = text.trim().replace(/[.\s]+$/, '');
  const prompt = s.timed ? `[0.0s:${seconds}.0s] ` + (effect ? `A single sound effect that starts right away: ${what}. Nobody speaks. Only this sound, close and clear, then silence.`
    : `Steady background sound to sit quietly under a narrator: ${what}. Nobody speaks. The level stays even from start to end, with no sudden sounds.`)
    : `${what.slice(0, Math.min(400, s.chars - 60))}. ${!s.effects ? 'Instrumental background music, even in volume, no vocals.' : effect ? 'Close and clear, no speech.' : 'Steady and even, no speech.'}`;
  const more = {...(s.field && {[s.field]: seconds}), ...(s.seconds && {duration_seconds: seconds}), ...(s.loop && {loop: !effect}), ...(s.follow && follow && {prompt_influence: follow}), ...s.fixed};
  return s.type === 'nano' ? {model: s.model, input: prompt, ...more} : {model: s.model, input: {prompt, ...more}};
}

// ---------- pictures from a description ----------
// Characters can go along as reference pictures. A model that takes them has `refs`: `most` is how many, `field` where SpicyAPI wants them,
// `token` how its maker writes "Image 1" in the words, and `as` what else differs from painting from words alone, such as another model ID.
export const withRefs = s => ({...s, ...s.refs.as});
const TAKES = 'Character references';
// NanoGPT: some models take pictures themselves, others have a twin that does. Style references and the like are something else.
const nanoTakes = m => {
  const most = num(m.supported_parameters?.max_input_images), tags = m.tags || [];
  return !m.architecture?.input_modalities?.includes('image') || tags.some(x => /^(style-reference|upscale|utility|virtual-try-on|depth-.*)$/.test(x)) ? 0 : most > 1 ? most : tags.includes('image-edit') ? 1 : 0;
};
const nanoTwin = (m, all) => nanoTakes(m) ? m : ['/edit', '/image-edit', '/edit-image', '-edit', '-image-to-image'].map(x => all.find(y => y.id === m.id.replace(/\/text-to-image$/, '') + x)).find(y => y && nanoTakes(y));
function nanoRefs(v, m, all) {
  const twin = nanoTwin(m, all);
  if (!twin) return null;
  const {model, chars, price, fixed} = nanoPicture(v, twin);
  return {most: nanoTakes(twin), token: twin.description?.match(/<[a-z_ ]+1>/i)?.[0].replace('1', '{index}') || 'Image {index}', as: {model, chars, price, fixed}};
}
// SpicyAPI says in each model's schema what its picture fields are for. `reference_image_urls` steers a new picture, and some models mean only its style.
// `image_urls` belongs to the version of the same family that edits and combines pictures. A lone `image_url` is the picture to change:
// where it comes with a strength, or sets the shape of the result, the portrait itself would be painted over.
function spicyRefs(v, m, all) {
  const props = x => x.inputSchema?.properties || {}, asks = (x, field) => usable(x) && props(x).prompt && (x.inputSchema.required || []).every(y => y === 'prompt' || y === field);
  const about = props(m).reference_image_urls?.description || '', edit = all.find(x => x !== m && x.family === m.family && x.tasks?.includes('image-to-image') && ['image_urls', 'image_url'].some(k => props(x)[k] && asks(x, k)));
  const take = (x, field, most) => { const {model, chars, price, fixed} = spicyPicture(v, x); return {most, field, token: props(x).prompt['x-ui']?.reference_tokens?.[field] || 'Image {index}', as: {model, chars, price, fixed}}; };
  if (props(m).reference_image_urls && asks(m, 'reference_image_urls') && (!/style/i.test(about) || /subject|identity|character|person/i.test(about))) return take(m, 'reference_image_urls', props(m).reference_image_urls.maxItems || 1);
  if (!edit) return null;
  const p = props(edit);
  if (p.image_urls) return take(edit, 'image_urls', p.image_urls.maxItems || 1);
  return p.aspect_ratio && !p.strength && !p.reference_image_urls && !/(keeps|retains)\b.*\b(ratio|shape)/i.test(p.image_url.description || '') ? take(edit, 'image_url', 1) : null;
}
// Every picture model with what it accepts, in one answer. `search` narrows it to one family, which is a small one.
const spicyImages = async (v, key, search) => (await (await request(`${v.base}/models?modality=image&includeSchema=1${search ? '&search=' + encodeURIComponent(search) : ''}`, {key})).json()).data.items;
// OpenAI takes them at another address, and Google only in its own way of asking. Other services may or may not, and do not say.
function plainRefs(v) {
  if (v.type === 'gemini') return /gemini/i.test(v.model) ? {most: /2\.5/.test(v.model) ? 3 : 14, token: 'Image {index}', as: {root: v.base.replace(/\/openai$/, ''), path: `/models/${v.model}:generateContent`, auth: 'x-goog-api-key'}} : null;
  if (v.type === 'openai' && !/gpt/i.test(v.model)) return null;
  return {most: 16, token: 'Image {index}', as: {path: '/images/edits'}, ...v.type === 'custom' && {maybe: true}};
}
// Models that need more than words, or make something other than one plain picture.
const NO_COVER = /lora|controlnet|vector|svg|transparent|layer|sprite|panorama|background|character|pulid|upscale|[-/]edit|image-to-image|image-4\.0-(set|long)/i;
// How many pixels wide a size is, in all the ways services write it: "1k", "1024x1024", "1:1", "square_hd". 0 when it is not square.
function wide(size) {
  const s = String(size).toLowerCase(), [, a, b] = s.match(/^(\d+)[x*](\d+)$/) || [], [, n, unit] = s.match(/^([\d.]+)(k|mp|)$/) || [];
  return a ? a === b ? +a : 0 : n ? unit === 'k' ? n * 1024 : unit === 'mp' ? Math.round(Math.sqrt(n) * 1024) : n >= 256 ? +n : 0 : {'1:1': 1023, square_hd: 1024, square: 512}[s] || 0;
}
// A cover needs about a thousand pixels. More costs more and would not show.
function coverSize(list = []) {
  const all = list.filter(wide).sort((a, b) => wide(a) - wide(b));
  return all.find(x => wide(x) >= 1000) ?? all.at(-1) ?? (list.includes('auto') ? 'auto' : list[0]);
}
const painter = ({id, name, by, price, about, created, refs}) => ({id, name, created: created || 0, price: price ?? null, cost: price == null ? '' : (about ? 'about ' : '') + dollars(price), facets: {'Good at': refs ? [TAKES] : [], Maker: [maker(by)].filter(Boolean)}});
// `price` is for one picture. It counts toward the book's total where the service does not say what it charged.
const among = x => Array.isArray(x) ? x : x?.values || x?.enum || x?.options || [];
function nanoPicture(v, m) {
  const p = m.supported_parameters || {}, sizes = among(p.resolutions), size = coverSize(sizes), flat = x => String(x).toLowerCase().replace('*', 'x');
  // Some are asked for a shape and priced by resolution. They make the smallest one unless told otherwise.
  const list = Object.entries(m.pricing?.per_image || {}), price = num((list.find(([k]) => flat(k) === flat(size)) || (new Set(list.map(x => x[1])).size === 1 ? list[0] : list.find(([k]) => k === coverSize(list.map(x => x[0]))) || []))[1]);
  return {...v, picture: true, path: '/images/generations', model: m.id, name: m.name || m.id, chars: num(p.max_prompt_characters) || 4000, price,
    fixed: {n: 1, ...(size && size !== 'auto' && {size}), ...(among(p.aspect_ratio).includes('1:1') && {aspect_ratio: '1:1'}), response_format: 'b64_json'}};
}
function spicyPicture(v, m) {
  const p = m.inputSchema?.properties || {}, fixed = {}, pixels = x => Math.min(x.maximum || 1024, Math.max(x.minimum || 1024, 1024));
  if (p.aspect_ratio?.enum?.includes('1:1')) fixed.aspect_ratio = '1:1';
  for (const k of ['resolution', 'size']) if (p[k]?.enum) fixed[k] = coverSize(p[k].enum);
  for (const k of ['width', 'height']) if (p[k] && !p.size && !p.resolution && !p.aspect_ratio) fixed[k] = pixels(p[k]);
  if (p.num_outputs) fixed.num_outputs = 1;
  if (p.output_format?.enum?.includes('jpeg')) fixed.output_format = 'jpeg';
  // Prices are listed per variant, such as "quality=low;resolution=1k" or just "1k".
  const sent = {...Object.fromEntries(Object.entries(p).map(([k, x]) => [k, x.default])), ...fixed}, list = m.pricing || [];
  const hit = list.find(x => x.variant?.includes('=') ? x.variant.split(';').every(y => { const [k, z] = y.split('='); return String(sent[k] ?? '') === decodeURIComponent(z); }) : x.variant && Object.values(sent).includes(x.variant)) || (list.length === 1 ? list[0] : list.find(x => !x.variant));
  return {...v, picture: true, model: m.model, name: m.familyDisplayName || m.model, chars: p.prompt?.maxLength || 4000, price: num(hit?.price), fixed};
}
const routerPicture = (v, m, offers) => {
  const p = m.supported_parameters || {}, size = coverSize(p.resolution?.values), low = String(size ?? '').toLowerCase();
  // What each provider behind the model would charge. The dearest counts, as any of them may be used.
  const prices = offers.map(({pricing = []}) => {
    const out = pricing.filter(x => x.billable === 'output_image'), each = out.filter(x => x.unit === 'image'), area = out.find(x => x.unit === 'megapixel'), name = x => String(x.variant ?? '').toLowerCase();
    const graded = each.filter(x => low && name(x).endsWith('_' + low)), one = each.find(x => low && name(x) === low)?.cost_usd ?? (graded.length ? Math.max(...graded.map(x => x.cost_usd)) : each.find(x => !x.variant)?.cost_usd);
    return out.some(x => x.unit === 'token') || one == null && !area ? null : (one || 0) + (area ? area.cost_usd * 1.05 : 0);
  }), known = prices.length > 0 && prices.every(x => x != null);
  const most = num(p.input_references?.max);
  return {...v, picture: true, refs: most ? {most, token: 'Image {index}', as: {}} : null, path: '/images', model: m.id, name: (m.name || m.id).replace(/^[^:]+: /, ''), chars: 4000, price: known ? Math.max(...prices) : null,
    fixed: {...(p.aspect_ratio?.values?.includes('1:1') && {aspect_ratio: '1:1'}), ...(size && size !== 'auto' && {resolution: size}), ...(p.output_format?.values?.includes('jpeg') && {output_format: 'jpeg'})}};
};
// What any service with OpenAI's way of asking takes. None of them lists a price.
const plainPicture = v => ({...v, picture: true, refs: plainRefs(v), path: '/images/generations', name: v.name || v.model, chars: 4000, price: null, fixed: {n: 1, ...(v.type === 'gemini' ? {response_format: 'b64_json'} : {size: '1024x1024'})}});
const nanoImages = async (v, key) => (await data(v.base + '/image-models?detailed=true', key)).filter(usable);
const nanoPictures = all => all.filter(m => m.architecture?.input_modalities?.includes('text') && (!m.tags || m.tags.includes('text-to-image')) && !NO_COVER.test(m.id));
const routerPictures = async (v, key) => (await data(v.base + '/images/models', key)).filter(m => m.architecture?.input_modalities?.includes('text') && !NO_COVER.test(m.id));
export async function pictureModels({type, base}, key) {
  const v = {type, base};
  if (type === 'nano') { const all = await nanoImages(v, key); return nanoPictures(all).map(m => { const s = nanoPicture(v, m); return painter({id: m.id, refs: nanoTwin(m, all), name: m.name, by: m.owned_by, price: s.price, about: m.pricing?.billing === 'actual_usage', created: m.created === UNDATED ? 0 : m.created}); }); }
  if (type === 'openrouter') {
    // The list with prices says what a picture of the usual size costs in tokens. Models that also charge for words have no price per picture.
    const [list, priced] = await Promise.all([routerPictures(v, key), data(base + '/models?output_modalities=image', key).catch(() => [])]), rate = new Map(priced.map(m => [m.id, m.pricing || {}]));
    return list.map(m => { const [by, name] = m.name?.includes(': ') ? m.name.split(/: (.*)/) : [m.id.split('/')[0], m.name], p = rate.get(m.id) || {}, n = num(p.image_output); return painter({id: m.id, name, by, refs: num(m.supported_parameters?.input_references?.max), price: n && !num(p.prompt) && !num(p.completion) ? n * 4175 : null, about: true, created: m.created}); });
  }
  if (type === 'spicy') {
    const all = await spicyImages(v, key);
    return all.filter(m => m.tasks?.includes('text-to-image') && usable(m) && !NO_COVER.test(m.model) && (m.inputSchema?.required || []).every(x => x === 'prompt'))
      .map(m => painter({id: m.model, name: m.familyDisplayName, by: m.provider, refs: spicyRefs(v, m, all), price: spicyPicture(v, m).price ?? num(m.startingPrice?.price)}));
  }
  const all = (await writerModels({type: 'custom', base}, key)).map(m => type !== 'custom' && plainRefs({type, base, model: m.id}) ? {...m, facets: {...m.facets, 'Good at': [TAKES]}} : m), some = all.filter(m => /image|imagen|flux|diffusion|dall/i.test(m.id) && !/image-to|edit/i.test(m.id));
  return some.length || type !== 'custom' ? some : all;
}
// The chosen model as it is today: its price, and what to send for a square picture.
export async function describePicture({type, base, model, name}, key) {
  const v = {type, base}, away = () => Error(`${WRITERS[type][0]} no longer offers this picture model. Choose another one.`);
  if (type === 'nano') { const all = await nanoImages(v, key), m = nanoPictures(all).find(m => m.id === model); if (!m) throw away(); return {...nanoPicture(v, m), refs: nanoRefs(v, m, all)}; }
  if (type === 'openrouter') {
    const m = (await routerPictures(v, key)).find(m => m.id === model);
    if (!m) throw away();
    return routerPicture(v, m, (await (await request(`${base}/images/models/${model}/endpoints`, {key})).json()).endpoints || []);
  }
  if (type !== 'spicy') return plainPicture({...v, model, name});
  // A model and its version for pictures come in the same answer, so it is never known by half.
  const all = await spicyImages(v, key, model.replace(/\/[^/]+$/, '')), m = all.find(x => x.model === model);
  if (!m || !usable(m)) throw away();
  if ((m.inputSchema?.required || []).some(x => x !== 'prompt')) throw Error('This model needs a picture to start from. Choose another one.');
  return {...spicyPicture(v, m), refs: spicyRefs(v, m, all)};
}
// `pictures` are the references as data URLs, in the order the words number them. `s` is then the model as withRefs gives it.
export function pictureRequest(s, prompt, pictures = []) {
  if (!pictures.length) return s.type === 'spicy' ? {model: s.model, input: {prompt, ...s.fixed}} : {model: s.model, prompt, ...s.fixed};
  const {token, field} = s.refs, words = prompt.replace(/\bImage (\d+)\b/g, (x, n) => +n && n <= pictures.length ? token.replace('{index}', n) : x);
  if (s.type === 'spicy') return {model: s.model, input: {prompt: words, ...s.fixed, [field]: field === 'image_url' ? pictures[0] : pictures}};
  if (s.type === 'gemini') return {contents: [{parts: [...pictures.flatMap((x, i) => { const [, mimeType, data] = x.match(/^data:([^;]+);base64,(.*)$/); return [{text: `Image ${i + 1}:`}, {inlineData: {mimeType, data}}]; }), {text: words}]}],
    generationConfig: {responseModalities: ['IMAGE'], imageConfig: {aspectRatio: '1:1'}}};
  return {model: s.model, prompt: words, ...s.fixed, ...s.type === 'nano' ? pictures.length > 1 ? {imageDataUrls: pictures} : {imageDataUrl: pictures[0]}
    : s.type === 'openrouter' ? {input_references: pictures.map(url => ({type: 'image_url', image_url: {url}}))} : {images: pictures.map(image_url => ({image_url}))}};
}

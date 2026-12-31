// Prices and phone numbers in words, worked out on the phone before any AI reads the chapter. No browser APIs.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ',,twenty,thirty,forty,fifty,sixty,seventy,eighty,ninety'.split(','), BIG = ['', ' thousand', ' million', ' billion', ' trillion'];

const small = n => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + small(n % 100) : '');
export function inWords(n) {
  if (!n) return 'zero';
  const out = [];
  for (let i = 0; n; i++, n = Math.floor(n / 1000)) if (n % 1000) out.unshift(small(n % 1000) + BIG[i]);
  return out.join(' ');
}
const digits = s => [...s].map(d => ONES[d]).join(' ');

// One and many of the main unit, then of the hundredth. Yen has no hundredths.
const MONEY = {'$': ['dollar', 'dollars', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '€': ['euro', 'euros', 'cent', 'cents'], '¥': ['yen', 'yen']};
const SCALE = {k: 'thousand', thousand: 'thousand', m: 'million', mn: 'million', million: 'million', b: 'billion', bn: 'billion', billion: 'billion', trillion: 'trillion'};
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, UNIT = String.raw`(?:\s?(?:thousand|million|billion|trillion)|[kK]|[mM]n?|[bB]n?)(?![\p{L}\p{N}])`;
const PRICE = new RegExp(String.raw`(?<![\p{L}\p{N}_$£€¥.,])([$£€¥])(${NUM})(${UNIT})?(?:[-–][$£€¥]?(${NUM})(${UNIT})?)?(?![\p{L}\p{N}_]|[.,]\d)`, 'gu');
const PHONE = /(?<![\p{L}\p{N}_-])(?:(1)[-. ])?(?:\((\d{3})\) ?|(\d{3})([-.]))(\d{3})[-.](\d{4})(?![\p{L}\p{N}_]|[-.]\d)/gu;

const plain = s => { const [whole, part] = s.replace(/,/g, '').split('.'); return inWords(+whole) + (part ? ' point ' + digits(part) : ''); };
function price(sign, num, unit, num2, unit2, single) {
  const [one, many, cent, cents] = MONEY[sign], scale = u => u ? ' ' + SCALE[u.trim().toLowerCase()] : '', [whole, part] = num.replace(/,/g, '').split('.');
  if (num2) return `${plain(num)}${scale(unit)} to ${plain(num2)}${scale(unit2)} ${single ? one : many}`;
  if (unit || part && (part.length !== 2 || !cent)) return `${plain(num)}${scale(unit)} ${single ? one : many}`;
  const n = +whole, c = +(part || 0), main = `${inWords(n)} ${single || n === 1 ? one : many}`, rest = `${inWords(c)} ${c === 1 ? cent : cents}`;
  return !c ? main : n ? `${main} and ${rest}` : rest;
}

// What to say for each price and phone number in a text, as [written, said, why].
export function figures(text) {
  const out = new Map();
  for (const m of text.matchAll(PRICE)) {
    if ([m[2], m[4]].some(n => n && n.replace(/\..*|,/g, '').length > 15)) continue;
    // “A $500 reward” is a five hundred dollar reward. Said both ways in one line, the article goes along to tell them apart.
    const lead = text.slice(0, m.index).match(/(?<!\p{L})(?:an?|another|each|every) $/iu)?.[0], next = text.slice(m.index + m[0].length);
    const single = lead ? /^ \p{L}/u.test(next) : /^ (?:bill|note|coin)s?(?!\p{L})/u.test(next), said = price(m[1], m[2], m[3], m[4], m[5], single);
    const was = out.get(m[0]);
    if (!was || was[0] === said) { out.set(m[0], [said, 'Price', single && lead]); continue; }
    const [mine, theirs] = single ? [lead, ''] : ['', was[2]];
    if (theirs) { out.set(theirs + m[0], [theirs + was[0], 'Price']); out.set(m[0], [said, 'Price']); }
    else if (mine) out.set(mine + m[0], [mine + said, 'Price']);
  }
  for (const m of text.matchAll(PHONE)) out.set(m[0], [[m[1], m[2] || m[3], m[5], m[6]].filter(Boolean).map(digits).join(', '), 'Phone number']);
  return [...out].map(([word, [say, why]]) => ({word, say, why}));
}

// The words are English, so a book in another language keeps its figures for the AI to read.
const count = (text, re) => (text.match(re) || []).length;
export const isEnglish = text => count(text, /(?<!\p{L})(?:the|and|of|was|you|to|it|is|that|for)(?!\p{L})/giu) >= count(text, /(?<!\p{L})(?:der|das|und|ist|nicht|el|los|que|una|le|les|est|une|di|che|il|não|uma|het|een|och|att|som)(?!\p{L})/giu) && count(text, /\p{Script=Latin}/gu) * 2 >= count(text, /\p{L}/gu);

// Gives lines their readings. A reading that is already there stays, and so does every line `fixed` says is recorded.
export function sayFigures(source, rows, known, fixed) {
  const added = [];
  if (!isEnglish(source)) return added;
  for (const r of rows) for (const {word, say, why} of figures(r.source)) {
    if (Object.hasOwn(r.say || {}, word) || Object.hasOwn(known, word)) continue;
    if (fixed(r)) break;
    r.say = {...r.say, [word]: say};
    r.why = {...r.why, [word]: why};
    added.push(word);
  }
  return added;
}

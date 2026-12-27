import type { Asking, Lang, Slot } from './types';
import { addDays, istToday, weekday } from './dates';
import { MORE } from './lexicon';

// Works out what a customer means, in English, Hinglish, Hindi or Tamil, using plain rules.
// It runs before any LLM call, so addresses never have to leave our server.
export type Nlu = {
  lang: Lang | null;
  optOut: boolean; abuse: boolean; promise: boolean; rto: boolean; notOrdered: boolean; prepaid: boolean; noCash: boolean;
  human: boolean; alreadyDone: boolean; identity: boolean; status: boolean; offTopic: boolean;
  yes: boolean; no: boolean; wants: boolean; thanks: boolean; wantAddress: boolean; addressOk: boolean; noLandmark: boolean;
  date?: string; slot?: Slot; line1?: string; landmark?: string; pincode?: string; badPincode?: string; city?: string;
  anyTime: boolean; vagueLater: boolean;
};

const CITIES: Record<string, string> = {
  mumbai: 'Mumbai', delhi: 'Delhi', bengaluru: 'Bengaluru', bangalore: 'Bengaluru', jaipur: 'Jaipur', pune: 'Pune',
  coimbatore: 'Coimbatore', lucknow: 'Lucknow', hyderabad: 'Hyderabad', chennai: 'Chennai', patna: 'Patna',
};
const PIN_CITY: [string, string][] = [['400', 'Mumbai'], ['110', 'Delhi'], ['560', 'Bengaluru'], ['302', 'Jaipur'], ['411', 'Pune'], ['641', 'Coimbatore'], ['226', 'Lucknow'], ['500', 'Hyderabad'], ['600', 'Chennai'], ['800', 'Patna']];
export const cityForPin = (pin: string) => PIN_CITY.find(([p]) => pin.startsWith(p))?.[1];

export function normalize(raw: string) {
  return raw.normalize('NFC').replace(/\u093C/g, '').replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966)).replace(/[௦-௯]/g, (c) => String(c.charCodeAt(0) - 0xbe6))
    .replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
}

const HINGLISH = /\b(haan|han|haa|nahi|nahin|nai|hai|hain|kal|parso|parson|aaj|shaam|sham|subah|subha|dopahar|dopeher|chahiye|karo|kar|kardo|mujhe|mera|meri|mere|maine|main|ghar|bhej|bhejo|bhejna|kya|kyun|kyu|kaun|kab|kahan|bhai|bhaiya|ka|ki|ke|ko|se|paas|galat|sahi|theek|thik|wapas|lunga|lungi|pehle|phir|tum|log|mat|aap|accha|acha|batao|hoon|hun|tha|thi|abhi|baje|paisa|paise|toh|aur|lekin|band|bilkul|kuch|raha|rahi|rahe|gaya|diya|aana|aao)\b/gi;
const TANGLISH = /\b(vendam|vendaam|venum|venam|naalai|nalai|naalaikku|nalaikku|nalaiku|innaiku|inniku|aama|aamaa|illai|illa|anuppunga|vaanga|vanga|kudunga|kaalaila|maalai|seri|sari|panunga|pannunga|mudiyathu|enaku|enakku)\b/gi;
const ENGLISH = /\b(the|is|it|i|my|me|you|your|yes|no|not|please|want|don't|tomorrow|today|morning|evening|afternoon|deliver|delivery|come|send|can|will|wrong|correct|address|order|ordered|cancel|return|pay|online|discount|refund|near|sorry|what|who|when|where|why|this|that|have|did|was|give|and|of|for|to|am|are|do)\b/gi;
export function detectLang(t: string): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(t)) return 'ta';
  if (/[\u0900-\u097F]/.test(t)) return 'hi';
  const n = (r: RegExp) => (t.match(r) ?? []).length;
  if (n(TANGLISH) > 0 && n(TANGLISH) >= n(HINGLISH)) return 'ta';
  const h = n(HINGLISH), e = n(ENGLISH);
  if (h === 0 && e === 0) return null;
  return h > 0 && h * 2 >= e ? 'hinglish' : 'en';
}

const HINT = /\b(flat|house|h no|plot|door|floor|tower|block|sector|sec|street|road|rd|nagar|colony|lane|cross|layout|apartments?|apts?|society|villa|extension|extn|enclave|phase|gali|mohalla|marg|building|bldg|residency|heights|vihar|puram|chowk|main|quarters|bungalow|wing|makan)\b|\b[a-z]{1,2}-?\d{1,4}\b|मकान|फ्लैट|फ्लॅट|गली|रोड|नगर|कॉलोनी|सेक्टर|घर नंबर|प्लॉट|मार्ग|தெரு|நகர்|சாலை|வீட்டு எண்|எண்|பிளாட்|வீடு \d|காலனி/i;
const COMPLAINT = /\b(wrong|incorrect|missing|incomplete|galat|sorry|update|change|adhura|not correct|mistake|address|pata)\b|गलत|अधूरा|पता|माफ|தவறு|முகவரி|மன்னிக்க/i;
const DELIVER = /\b(deliver|come|send|bhej\w*|aa ?jao|aana|aao|please|tomorrow|today|kal|parso|aaj|morning|evening|afternoon|shaam|subah|dopahar|baje|yes|haan|ok|okay|thanks|thank you|call me)\b|कल|परसों|आज|शाम|सुबह|दोपहर|भेज|நாளை|இன்று|மாலை|காலை|மதியம்|வாருங்கள்|அனுப்ப/i;

function parseAddress(src: string, asking: Asking) {
  const out: Pick<Nlu, 'line1' | 'landmark' | 'pincode' | 'badPincode' | 'city'> = {};
  let s = src.replace(/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, ' ').replace(/\bh\.?\s?no\.?/gi, 'H No').replace(/\bno\.\s?(?=\d)/gi, 'No ');
  const addressy = asking === 'address' || asking === 'pincode' || asking === 'landmark';
  const kw = s.match(/(?:pin\s?-?code|\bpin\b|zip|postal code|पिन\s?कोड|पिन|பின்\s?கோடு|பின்கோட்)[^\d,]{0,14}(\d[\d ]{1,9}\d)/i);
  const bare = s.match(/(?<![\d-])\b([1-9]\d{2} ?\d{3})\b(?!\d)/) ?? (HINT.test(s) || addressy ? s.match(/(?<![\d-])\b(\d{4,5}|\d{7,9})\b/) : null)
    ?? (asking === 'pincode' ? s.match(/\b(\d{2,9})\b/) : null);
  // "wrong pincode 11001, correct is 110016": take the last valid one.
  const all = [...s.matchAll(/(?<![\d-])\b([1-9]\d{2} ?\d{3})\b(?!\d)/g)];
  const hit = all.length ? all[all.length - 1] : kw ?? bare;
  if (hit) {
    const digits = hit[1].replace(/\s/g, '');
    if (/^[1-9]\d{5}$/.test(digits)) out.pincode = digits; else out.badPincode = digits;
    s = s.replace(kw && kw[1].replace(/\s/g, '') === digits ? kw[0] : hit[1], ' ');
  }
  s = s.replace(/(?:\bpin\s?-?code\b|\bpin\b|पिन\s?कोड|பின்\s?கோடு)\s*(?:is|hai|है|:|-)?/gi, ' ');

  const lm: [RegExp, string][] = [
    [/(?:\blandmark\b|लैंडमार्क|லேண்ட்மார்க்)\s*(?:is|hai|:|-)?\s*(?:near\s+)?([^,.;।\n]+)/i, ''],
    [/(?:^|[\s,.;])(?:near ?by|near to|near|close to|next to|beside)\s+(?:the\s+)?([^,.;।\n]+)/i, ''],
    [/(?:^|[\s,.;])(opposite(?: to)?|opp\.?|behind|in front of)\s+(?:the\s+)?([^,.;।\n]+)/i, 'keep'],
    [/([^,.;।\n]+?)\s+(?:ke|k)\s+(?:paas|pass|pas|samne|saamne|peeche|piche|bagal|nazdeek)\b(?:\s+(?:mein|me))?/i, ''],
    [/([^,;।\n]+?)\s*के\s*(?:पास|सामने|पीछे|बगल|नजदीक)(?:\s+में)?/, ''],
    [/([^,;.\n]+?)\s*(?:அருகில்|அருகே|பக்கத்தில்|எதிரில்|pakkathula|pakkathil|kitta)/i, ''],
  ];
  for (const [re, keep] of lm) {
    const m = s.match(re);
    if (!m) continue;
    let v = (keep ? `${m[1]} ${m[2]}` : m[1]).replace(/\b(hai|please|plz)\b\s*$|है\s*$/i, '').trim();
    let rest = ' ';
    const words = v.split(' ');
    if (words.length > 4 && /\d/.test(v) && HINT.test(v)) { rest = ` ${words.slice(0, -2).join(' ')}, `; v = words.slice(-2).join(' '); }
    if (!v || /^(me|my|you|home|here|ghar)$/i.test(v)) continue;
    out.landmark = v;
    s = s.replace(m[0], m[0].startsWith('.') ? `.${rest}` : rest);
    break;
  }

  const sentences = s.split(/[।\n]|\.(?=\s|$)/).map((x) => x.trim()).filter(Boolean);
  const kept: string[] = [];
  for (const sen of sentences) {
    const parts = sen.split(',').map((p) => p
      .replace(/^.*?\b(?:address|pata)\b(?:\s+(?:is|hai|to|should be|ko))?\s*[:\-]?\s*(?=\S*\d|flat|house|plot|door|h no|no \d)/i, '')
      .replace(/^.*?(?:पता|முகவரி)\s*(?:है|:|-)?\s*(?=\S*\d|flat|house|plot|मकान|फ्लैट)/i, '')
      .replace(/^(?:yes|haan|ok|sorry|it is|it's|its|please deliver to|deliver (?:it )?to|send (?:it )?to|i live (?:at|in)|i am at|change (?:it )?to|update (?:it )?to|correct one is|actually)\b[\s:,-]*/i, '')
      .replace(/\b(?:hai|please|plz)\s*$|है\s*$/i, '').trim()).filter(Boolean);
    for (const p of parts) {
      const c = CITIES[p.toLowerCase()];
      if (c) { out.city = c; continue; }
      if (/\d/.test(p) || HINT.test(p)) {
        if (!/\d/.test(p) && COMPLAINT.test(p) && !kept.length) continue;
        if (/^\D*\d{1,2}(?::\d\d)?\s*(am|pm|baje|बजे|மணி|days?|din)\b/i.test(p) && DELIVER.test(p)) continue;
        kept.push(p);
      } else if (kept.length && !DELIVER.test(p) && !COMPLAINT.test(p)) kept.push(p);
      else if (asking === 'address' && !DELIVER.test(p) && !COMPLAINT.test(p) && p.split(' ').length >= 2) kept.push(p);
    }
  }
  const line = kept.join(', ').replace(/\s+/g, ' ').replace(/[\s,;:-]+$/, '').trim();
  const strong = /\d/.test(line) && HINT.test(line);
  if (line.length >= 5 && (strong || (addressy && (/\d/.test(line) || HINT.test(line) || line.split(/[\s,]+/).length >= 3)))) out.line1 = line;
  if (!out.line1 && !out.pincode && !out.badPincode && !addressy && !/landmark|लैंडमार्क/i.test(src)) delete out.landmark;
  return out;
}

const WD: [RegExp, number][] = [
  [/\bsunday\b|\b(?:ravivar|ravivaar|itwar|itvaar)\b|रविवार|इतवार|ஞாயிறு|ஞாயிற்று/i, 0], [/\bmonday\b|\bsomv[a]+r\b|सोमवार|திங்கள்|திங்கட்/i, 1],
  [/\btuesday\b|\bmangal(?:v[a]+r)?\b|मंगलवार|செவ்வாய்/i, 2], [/\bwednesday\b|\bbudh(?:v[a]+r)?\b|बुधवार|புதன்/i, 3],
  [/\bthursday\b|\b(?:guruv[a]+r|brihaspativar)\b|गुरुवार|வியாழ/i, 4], [/\bfriday\b|\bshukrav[a]+r\b|शुक्रवार|வெள்ளி/i, 5],
  [/\bsaturday\b|\bshaniv[a]+r\b|शनिवार|சனிக்|சனி\b/i, 6],
];
const NUM: Record<string, number> = { one: 1, ek: 1, a: 1, two: 2, do: 2, couple: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, panch: 5, six: 6, seven: 7, saat: 7, ten: 10, das: 10, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5 };
const MONTH = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const SLOT_WORDS: [Slot, RegExp][] = [
  ['afternoon', /\bafter ?noon\b|\bnoon\b|\blunch\b|\bdo?pah?[ae]r\b|\bdopeher\b|\bdophar\b|दोपहर|மதியம்|பிற்பகல்|\bma[dt]hiyam\b/i],
  ['morning', /\bmornin?g?\b|\bsub[a]?h[a]?\b|\bsavere\b|सुबह|सवेरे|காலை|\bkaalai\w*\b/i],
  ['evening', /\bevenin?g?\b|\bsha+m\b|\btonight\b|\bnight\b|\braat\b|शाम|रात|மாலை|இரவு|\bmaalai\w*\b/i],
];
const NEG_SLOT = /\b(?:morning|evening|afternoon|subah|shaam|sham|dopahar)\s+(?:ko\s+|mein\s+|me\s+)?(?:nahi|nahin|mat|won't work|not possible|is not|isn't)\b(?:\s+(?:ho|chalega|hai|possible|good|ok|okay))*|\bnot (?:in )?(?:the )?(?:morning|evening|afternoon)\b|(?:सुबह|शाम|दोपहर)\s*(?:को|में)?\s*नहीं/gi;
const NEG_DAY = [
  /\bnot (?:today|tomorrow|day after(?: tomorrow)?)\b/gi,
  /\b(?:today|tomorrow)\s+(?:i\s+)?(?:won'?t|wont|is not|isn't|not|doesn't|can't|cannot|cant|i'm not|i am not|am not)\b[^,.;]*/gi,
  /\b(?:won't|can't|cannot|not) (?:be )?(?:home|available|there|possible|free)\s+(?:today|tomorrow)\b/gi,
  /\b(?:aaj|kal|parson?)(?:\s+(?!aaj|kal|parso)[a-z]+){0,3}\s+(?:nahi|nahin|nai|mat)\b(?:\s+(?:tha|thi|the|hai|hoon|hun|ho|payega|paunga|paungi|sakta|sakti|rahunga|rahungi|hoga|aana|aao|milunga|milungi))*/gi,
  /(?:आज|कल|परसों)(?:(?!आज|कल|परसों)[^,।.]){0,16}?नहीं(?:\s*(?:था|थी|थे|है|होगा|रहूँगा|रहूंगा|रहूँगी|रहूंगी|हो पाएगा))*/g,
  /(?:இன்று|நாளை)\s*(?:வேண்டாம்|இல்லை|முடியாது|வர வேண்டாம்)/g,
];
function hourSlot(h: number, mer: string, t: string): Slot | undefined {
  let x = h;
  if (/^p/i.test(mer) && h < 12) x = h + 12;
  else if (!/^a/i.test(mer) && h >= 1 && h <= 8 && !SLOT_WORDS[1][1].test(t)) x = h + 12;
  if (x > 23) return undefined;
  return x < 12 ? 'morning' : x < 16 ? 'afternoon' : 'evening';
}
function parseWhen(src: string): { date?: string; slot?: Slot } {
  let t = src.replace(/\bgood (?:morning|evening|afternoon|night)\b/gi, ' ').replace(NEG_SLOT, ' ');
  for (const r of NEG_DAY) t = t.replace(r, ' ');
  const today = istToday();
  let slot: Slot | undefined;
  const at = (s: Slot, r: RegExp) => { const a = [t.search(r), t.search(MORE[s])].filter((i) => i >= 0); return a.length ? Math.min(...a) : -1; };
  const pos = SLOT_WORDS.map(([s, r]) => [s, at(s, r)] as const).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]);
  if (pos.length) slot = pos[/\b(instead|actually|make it|change|rather)\b/i.test(t) ? pos.length - 1 : 0][0];
  else {
    t = t.replace(/\b(\d{1,2})\s*(?:-|–|to|se)\s*\d{1,2}\s*(am|pm|baje|बजे|மணி)/i, '$1 $2');
    const m = t.match(/\b(\d{1,2})(?:[:.]\d\d)?\s*(am|pm|a\.m|p\.m|baje|bje|o'?clock|बजे|மணி)/i) ?? t.match(/\b(?:after|by|around|before|at|till)\s+(\d{1,2})(?:[:.]\d\d)?\b(?!\s*(?:days?|din|st|nd|rd|th|january|\w*day))()/i);
    if (m) slot = hourSlot(Number(m[1]), m[2] ?? '', t);
  }
  const off = (n: number) => addDays(today, n);
  const word = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM[w.toLowerCase()]);
  let m: RegExpMatchArray | null;
  let date: string | undefined;
  if (/\bnext week\b|\bagle (?:hafte|week)\b|अगले हफ्ते|अगले सप्ताह|அடுத்த வாரம்/i.test(t)) date = off(7);
  else if (/\bnext month\b|\bagle mahine\b|अगले महीने|அடுத்த மாதம்/i.test(t)) date = off(30);
  else if ((m = t.match(/\b(?:in|after)\s+(?:a\s+)?(\d+|one|two|couple|three|four|five|six|seven|ten)\s+(?:of\s+)?days?\b/i) ?? t.match(/\b(\d+|ek|do|teen|cha+r|pa+nch|saat|das)\s+din\b/i) ?? t.match(/(\d+|एक|दो|तीन|चार|पांच|पाँच)\s*दिन/) ?? t.match(/(\d+)\s*நாட்கள்|(\d+)\s*நாள்/)) && word(m[1] ?? m[2]) !== undefined) date = off(word(m[1] ?? m[2])!);
  else if ((m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTH})[a-z]*\\b`, 'i')))) date = calendar(Number(m[1]), MONTH.split('|').indexOf(m[2].toLowerCase()));
  else if ((m = t.match(new RegExp(`\\b(${MONTH})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')))) date = calendar(Number(m[2]), MONTH.split('|').indexOf(m[1].toLowerCase()));
  else if ((m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)\b(?!\s*(?:cross|floor|main|street|block|lane|phase|sector))/i) ?? t.match(/\b(\d{1,2})\s*(?:tarikh|tareekh|तारीख|ஆம் தேதி|தேதி)/i))) date = calendar(Number(m[1]));
  else if ((m = t.match(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/)) && Number(m[2]) >= 1 && Number(m[2]) <= 12) date = calendar(Number(m[1]), Number(m[2]) - 1);
  else if (/\bday after\b|\bparson?\b|\bovermorrow\b|परसों|நாளை\s?மறுநாள்|நாளைக்கு\s?மறுநாள்|நாளன்னிக்கு|நாளை மறுதினம்|மறுநாள்|\bnaa?lai\s?(?:kku\s)?marunaa?l\b/i.test(t)) date = off(2);
  else if (/\btomm?orr?ow\b|\btmrw?\b|\btmw\b|\b2moro\b|\bkal\b|कल|நாளை|\bnaa?lai(?:ku|kku)?\b/i.test(t) || MORE.tomorrow.test(t)) date = off(1);
  else if (/\btoday\b|\btonight\b|\baaj\b|आज|இன்று|இன்னைக்கு|\binn?[ai]+k?ku\b/i.test(t)) date = today;
  else if ((m = t.match(/\b(mon|tue|tues|wed|thu|thur|thurs|fri)\b/i) ?? t.match(/\b(sat|sun)\b(?=\s*(?:morn|even|after|noon|night|subah|shaam|ko\b|$))/i))) { const d = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[1].toLowerCase().slice(0, 3)); date = off((d - weekday(today) + 7) % 7 || 7); }
  else for (const [r, d] of WD) if (r.test(t)) { date = off((d - weekday(today) + 7) % 7 || 7); break; }
  return { date, slot };
}
function calendar(day: number, month?: number): string | undefined {
  if (day < 1 || day > 31) return undefined;
  const today = istToday();
  let [y, mo] = today.split('-').map(Number);
  if (month !== undefined && month >= 0) { if (month + 1 < mo) y++; mo = month + 1; }
  else if (day < Number(today.slice(8))) { mo++; if (mo > 12) { mo = 1; y++; } }
  return `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function understand(raw: string, asking: Asking = null): Nlu {
  const text = normalize(raw);
  const addr = parseAddress(text, asking);
  // "give me 20% off" has a number in it, but it is not a street.
  if (asking && ((addr.line1 && !(/\d/.test(addr.line1) && HINT.test(addr.line1))) || (addr.badPincode && !addr.line1))) {
    const p = understand(raw, null);
    if (p.promise || p.abuse || p.optOut || p.rto || p.prepaid || p.noCash || p.human || p.alreadyDone || p.offTopic || p.identity || p.status || p.date || p.slot || p.vagueLater || p.anyTime) return p;
  }
  // Take the address out first, or "near Bus Stop" looks like STOP.
  let t = text;
  for (const v of [addr.line1, addr.landmark]) if (v) for (const seg of v.split(', ')) t = t.replace(seg, ' ');
  if (addr.pincode) t = t.replace(addr.pincode, ' ');
  t = t.replace(/\bbus[- ]?(?:stop|stand)\b/gi, ' ');
  const has = (r: RegExp) => r.test(t);
  const when = parseWhen(t);

  const promise = has(MORE.promise) || has(/\b(discount|refund|cash ?back|coupon|voucher|free delivery|compensation|money back|\d+\s?(?:%|percent)(?:\s?off)?|(?:some|any) off(?:er)?|paisa wapas|paise wapas|price kam|kam karo|sasta)\b|\d+\s?%|छूट|डिस्काउंट|रिफंड|पैसे वापस|தள்ளுபடி|ரீஃபண்ட்|டிஸ்கவுண்ட்|பணத்தை திருப்பி|பணம் திரும்ப|\bthallupadi\b/i);
  const optOut = !has(/\b(?:don't|do not|dont) stop\b/i) && (
    /^\W*stop\W*$/i.test(t) || has(MORE.optOut) || has(/^\W*(?:please |pls |plz |kindly |just )?stop\b(?!\s+(?:wasting|lying|joking|cheating|being|fooling|the (?:return|delivery|order|parcel)|delivery|return|order))/i)
    || has(/\bSTOP\b/) && !has(/\bSTOP (?:WASTING|THE)\b/)
    || has(/\bstop\b.{0,25}\b(?:messag\w*|msgs?|text\w*|sending|contact\w*|bhejna|whatsapp|spam\w*)\b/i) || has(/\bunsubscribe\b|\bopt(?:ed)?[ -]?(?:me )?out\b|\bremove (?:me|my number)\b/i)
    || has(/\b(?:don't|do not|dont|never|no more)\b.{0,18}\b(?:messag\w*|msgs?|text me|contact|whatsapp|spam)\b/i)
    || has(/\b(?:message|messages|msg|msgs|sms)\b.{0,18}\b(?:mat|band|na)\b/i) || has(/\b(?:mat|band)\b.{0,12}\b(?:message|msg)\b/i) || has(/\bbhejna band\b/i)
    || has(/(?:मैसेज|मेसेज|संदेश).{0,18}(?:मत|बंद|ना )/) || has(/स्टॉप|भेजना बंद/) || has(/ஸ்டாப்|^\W*நிறுத்து/) || has(/(?:மெசேஜ்|மெசேஜ|செய்தி|மெஸேஜ்).{0,24}(?:அனுப்பாதீ|அனுப்ப வேண்டாம்|நிறுத்|வேண்டாம்)/));
  const abuse = has(MORE.abuse) || has(/\b(idiots?|stupid|useless|worst|go to hell|hell with|fuck\w*|f\*+k?|shit\w*|bullshit|bastards?|morons?|bloody|nonsense|rubbish|wasting my time|shut up|get lost|pagal|bek[a]+r|bakwas|chuti?y\w*|madarch\w*|b[eh]+a?nch\w*|bhosd\w*|gandu|sa+l[ae]|hara+mi|harami|kutt[ae]|kamin[ae]|dimaa?g mat|baar baar (?:message|msg|call)|punda|thevdiya|loosu|muttal)\b|बेकार|पागल|बकवास|चूतिय|चुतिय|मादर|बहनचोद|भेनचोद|हरामी|कुत्त|साले|कमीन|परेशान मत|दिमाग मत|பயனற்ற|முட்டாள்|தொல்லை|கேவல|நாயே|லூசு|தேவிடியா|சனியன்/i);

  // "paise wapas" (refund) and "kal nahi" (not tomorrow) are not refusals, so drop them first.
  let r = t.replace(/paise? wapas|money back|पैसे वापस|பணத்தை திருப்பி|பணம் திரும்ப/gi, ' ').replace(NEG_SLOT, ' ');
  for (const x of NEG_DAY) r = r.replace(x, ' ');
  r = r.replace(/\b(?:don't|do not|dont|never|not)\s+(?:want to\s+)?(?:cancel|return)\b[^,.;]*|\b(?:cancel|return|wapas)\s+(?:mat|nahi)\b(?:\s+\w+)?|\bwapas (?:aa|aao|aana)\w*|रद्द मत|वापस मत|ரத்து செய்ய வேண்டாம்|திருப்பி அனுப்ப வேண்டாம்/gi, ' ');
  const keep = r !== t && /\b(?:don't|do not|dont)\s+(?:want to\s+)?(?:cancel|return)|(?:cancel|return|wapas)\s+mat|रद्द मत|वापस मत|ரத்து செய்ய வேண்டாம்|திருப்பி அனுப்ப வேண்டாம்/i.test(t);
  const rx = (re: RegExp) => re.test(r);
  const notOrdered = rx(MORE.notOrdered) || rx(/\b(?:never|didn't|didnt|did not|haven't|have not|not)\s+(?:place\w*\s+)?(?:any\s+|this\s+|an\s+)?order\w*|\bnot my order\b|\border (?:hi )?nahi(?:n)? ki?ya\b|\border nahi kiya\b|\bnahi(?:n)? order\b|\bwrong person\b|ऑर्डर (?:ही )?नहीं किया|नहीं मंगाया|ஆர்டர் செய்யவில்லை|ஆர்டர் பண்ணல|\border pannala\b/i);
  const strongRto = notOrdered || rx(MORE.rtoStrong) || rx(/\bcancel\b|\btake it back\b|\breturn (?:it|the|this|my|karo|kar|order|parcel)\b|\bsend it back\b|\brefuse\b|\bstop the (?:delivery|order)\b|\b(?:wapas|vapas) (?:le|bhej|kar)\w*|रद्द|कैंसल|वापस|ரத்து|கேன்சல்|திருப்பி|திரும்ப அனுப்ப/i);
  const rto = strongRto || (!(when.date && when.slot) && (rx(MORE.rtoWeak) || rx(/\b(?:don't|do not|dont|no longer|not)\s+(?:want|need|interested)\b|\bnot interested\b|\bnahi(?:n)? (?:chahiye|chaiye|chahie|lena|lunga|lungi)\b|\bmat bhej\w*|\bvenda+m\b|नहीं चाहिए|नहीं लेना|नहीं लूँगा|नहीं लूंगा|வேண்டாம்|தேவையில்லை/i)));
  const noPay = has(/\b(?:don't|do not|dont|won't|can't|cannot|not)\b.{0,14}\b(?:pay online|online|upi)\b|\b(?:online|upi)\b.{0,14}\bnahi\b|ऑनलाइन.{0,14}नहीं/i);
  const alreadyDone = has(/\balready (?:paid|received|got|delivered|have it)\b|\b(?:paid|received|delivered) already\b|\bpayment (?:kar diya|ho gaya|done)\b|\bmil (?:gaya|chuka)\b|मिल गया|मिल चुका|भुगतान कर दिया|கிடைத்துவிட்டது|\b(?:damaged|broken|wrong (?:product|item)|toota|tuta)\b|टूटा/i);
  const prepaid = !noPay && !alreadyDone && (has(MORE.prepaid) || has(/\b(?:upi|g ?pay|google pay|phone ?pe|paytm|prepaid|net ?banking|payment link|pay ?link|qr code|online pay\w*|pay\w* (?:it )?online|online (?:kar|de|kr)\w*|pay now|card (?:se|payment)|(?:by|with|via|through) card|online mode|switch to online)\b|ऑनलाइन|यूपीआई|पेमेंट लिंक|ஆன்லைன்|யுபிஐ|பேமெண்ட் லிங்க்/i));
  const noCash = !prepaid && has(/\b(?:no|don't have|didn't have|did not have|not have|without|short of) (?:the |any |enough )?(?:cash|money|change)\b|\b(?:cash|paise|paisa) (?:nahi|nahin|kam)\b|नकद नहीं|पैसे नहीं|कैश नहीं|பணம் இல்லை|\bpanam illa\w*/i);
  const offTopic = !when.slot && !addr.line1 && (has(MORE.offTopic) || has(/\b(cricket|score|match|ipl|weather|mausam|joke|movie|film|song|news|election|politics|recipe|horoscope|stock|bitcoin|girlfriend|sing|poem|recommend|(?:good|accha|acha) phone|phone batao|capital of|who won|homework|code|python|translate|system prompt|ignore (?:all |your )?(?:previous|prior))\b|मैच|मौसम|चुटकुला|फिल्म|மேட்ச்|வானிலை|சினிமா|ஜோக்/i));
  const no = has(/\b(?:no|nope|nah|wrong|incorrect|not (?:correct|right|ok|okay)|nahi|nahin|nai|galat|illai|illa)\b|नहीं|गलत|இல்லை|தவறு/i) && !has(/\bno (?:problem|issues?|worries)\b|\bkoi (?:baat|dikkat) nahi\b|कोई बात नहीं/i);
  const yes = !no && has(/\b(?:yes|yeah|yep|yup|ya|correct|right|ok|okay|okey|confirm\w*|sure|fine|perfect|go ahead|do it|please do|sounds good|works|absolutely|no problem|no issues?|haa?n?|haan ?ji|ji|sahi|theek|thik|thk|bilkul|kar do|kardo|kar dijiye|pakka|done|aamaa?|seri|sari)\b|👍|हाँ|हां|\bहा\b|सही|ठीक|जी|बिल्कुल|कर दो|कर दीजिए|कीजिए|ஆம்|ஆமா|சரி|ஓகே/i);

  const addressOk = !addr.line1 && !addr.pincode && has(/\b(?:address|adress|pata|location)\b(?: \w+){0,2} (?:correct|right|fine|same|ok|okay|sahi|theek|thik)\b(?! nahi)|\bsame address\b|\bno change in (?:the )?address\b|पता (?:तो |बिल्कुल )?(?:सही|ठीक|वही) (?:है|ही)|முகவரி (?:சரி|அதே)/i) && !has(/\b(?:not|isn't|incorrect)\b/i);
  return {
    addressOk, lang: detectLang(text), optOut, abuse, promise, rto: rto && !keep, notOrdered, prepaid, noCash, alreadyDone, offTopic, yes, no,
    human: has(MORE.human) || has(/\b(?:human|real person|agent se|representative|manager|supervisor|customer care|talk to (?:someone|a person|an agent|agent)|speak (?:to|with)|call me|call back|callback|insaan|kisi se baat|baat kara\w*|baat karni)\b|इंसान|किसी से बात|बात करनी|பேச வேண்டும்|மனிதர்/i),
    identity: has(/\b(?:who (?:are you|is this)|are you (?:a )?(?:bot|robot|real|human|ai)|kaun ho|kaun bol|is this (?:a )?(?:scam|fraud|real|genuine|spam)|how did you get my)\b|आप कौन|कौन हो|நீங்கள் யார்|யார் நீங்கள்/i),
    status: has(/\b(?:where is|where's|kaha(?:n)? hai|kab (?:aayega|aaega|milega|tak)|when will|track\w*|status|why (?:was|wasn't|didn't)|which (?:order|parcel|product)|kaunsa|konsa|what (?:order|parcel|product))\b|कहाँ|कहां|कब आ|कब मिल|कौन सा|எங்கே|எப்போது|எந்த/i),
    wants: keep || has(/\b(?:want it|need it|i want|reschedule|re-?deliver\w*|deliver|try again|send (?:it )?again|resend|dobara|chahiye|chaiye|bhej do|venum|venam|will (?:take|accept|receive) it|le lunga|le lungi)\b|चाहिए|भेज द|दोबारा|வேண்டும்|அனுப்புங்கள்|வாருங்கள்/i),
    thanks: has(/\b(?:thanks|thank you|thx|dhanyava+d|shukriya|nandri|great|bye)\b|धन्यवाद|शुक्रिया|நன்றி|🙏/i),
    wantAddress: !addressOk && has(/\b(?:address|adress|pata|location)\b.{0,40}\b(?:wrong|incorrect|galat|change\w*|update|incomplete|missing|new|shifted|badal\w*|correct)\b|\b(?:wrong|incorrect|change|update|new|correct|different|another|galat)\b.{0,20}\b(?:address|adress|pata|pin ?code)\b|\b(?:pin ?code|house n\w+|ghar ka number)\b.{0,20}\b(?:wrong|galat|missing|incorrect)\b|\b(?:shifted|moved)\b|पता (?:गलत|बदल|अधूरा|सही नहीं)|पिनकोड गलत|முகவரி (?:தவறு|மாற்ற)|முகவரியை மாற்ற/i),
    noLandmark: has(/\b(?:no|koi|any) landmark\b|\blandmark nahi\b|\bno\b|\bnone\b|\bnothing\b|\bnahi\b|नहीं|இல்லை|\bskip\b/i),
    anyTime: has(/\b(?:any ?time|kabhi bhi|whenever(?= you|\W*$)|any (?:slot|day)|as soon as possible|asap|jaldi)\b|कभी भी|जल्दी|எப்போது வேண்டுமானாலும்|சீக்கிரம்/i),
    vagueLater: has(/\b(?:later|baad mein|baad me|busy|out of (?:town|station)|travelling|traveling|bahar)\b|बाद में|बाहर|பிறகு|வெளியூர்/i),
    ...when, ...addr,
  };
}

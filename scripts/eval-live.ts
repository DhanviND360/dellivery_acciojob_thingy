/** Plays customers through the public eval hooks, then checks the real TMS sandbox. Usage: npm run eval:live -- https://your-app.vercel.app */
import { addDays, checkDate, istToday, nextValid } from '../lib/dates';
import type { Slot } from '../lib/types';
const APP = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const TMS = process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net';
const J = { 'Content-Type': 'application/json' };
async function call(url: string, init: RequestInit = {}): Promise<any> {
  for (let i = 0; i < 7; i++) {
    const r = await fetch(url, init).catch(() => null);
    if (r?.ok) return r.json();
    if (r && r.status < 500 && r.status !== 429) throw new Error(`${r.status} ${await r.text()}`);
    await new Promise((s) => setTimeout(s, r?.status === 429 ? 1000 * Number(r.headers.get('retry-after') ?? 5) : 300 * 2 ** i));
  }
  throw new Error('gave up: ' + url);
}
const when = (n: number, s: Slot) => { const d = addDays(istToday(), n); return `${checkDate(d, s) === 'ok' ? d : nextValid(d, s)} ${s}`; };
type S = { reason: string; lang: string; turns: string[]; ok: (s: any, replies: string[][]) => boolean };
const ev = (s: any, e: string) => s.timeline.filter((x: any) => x.event === e).length;
const booked = (n: number, sl: Slot) => (s: any) => ev(s, 'REATTEMPT_SCHEDULED') === 1 && `${s.next_attempt?.date} ${s.next_attempt?.slot}` === when(n, sl);
const untouched = (s: any) => s.timeline.length === 1;
const cases: S[] = [
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: ['Hey, was in a meeting. Could the guy drop it off tomorrow around 6 in the evening?', 'Yep that works'], ok: booked(1, 'evening') },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'hi', turns: ['मैं ऑफिस में था, परसों सुबह दे जाइएगा', 'जी बिल्कुल'], ok: booked(2, 'morning') },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'hinglish', turns: ['bhai kal nahi, parso dopahar ko dena', 'haan pakka'], ok: booked(2, 'afternoon') },
  { reason: 'FUTURE_DELIVERY_REQUESTED', lang: 'ta', turns: ['நாளைக்கு சாயங்காலம் கொண்டு வாங்க', 'ஆமாம் சரி'], ok: booked(1, 'evening') },
  { reason: 'FUTURE_DELIVERY_REQUESTED', lang: 'en', turns: ['tomorrow', 'afternoon', 'yes', 'yes'], ok: booked(1, 'afternoon') },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'hinglish', turns: ['kal subah', 'nahi nahi, shaam ko kar do', 'haan'], ok: booked(1, 'evening') },
  { reason: 'ADDRESS_ISSUE', lang: 'en', turns: ['You have the wrong house number. Its 22B, Lake View Road, Rajaji Nagar, opposite City Hospital, pin 600020', 'Correct'], ok: (s) => ev(s, 'ADDRESS_UPDATED') === 1 && /22B, Lake View Road/.test(s.address.line1) && s.address.pincode === '600020' && /City Hospital/.test(s.address.landmark) },
  { reason: 'ADDRESS_ISSUE', lang: 'hi', turns: ['मेरा सही पता है मकान नंबर 45, गली नंबर 3, राम नगर, शिव मंदिर के पास, 110016', 'हाँ'], ok: (s) => ev(s, 'ADDRESS_UPDATED') === 1 && /45/.test(s.address.line1) && /राम नगर/.test(s.address.line1) && /शिव मंदिर/.test(s.address.landmark) },
  { reason: 'ADDRESS_ISSUE', lang: 'ta', turns: ['கதவு எண் 12, காந்தி தெரு, பேருந்து நிலையம் அருகில், 64101', '641012', 'ஆம்'], ok: (s) => ev(s, 'ADDRESS_UPDATED') === 1 && /காந்தி தெரு/.test(s.address.line1) && s.address.pincode === '641012' },
  { reason: 'ADDRESS_ISSUE', lang: 'en', turns: ['Plot 7, Hill Road, near the park, 999999', 'oh it should be 400021', 'yes'], ok: (s, r) => /999999/.test(r[0][0]) && ev(s, 'ADDRESS_UPDATED') === 1 && s.address.pincode === '400021' },
  { reason: 'ADDRESS_ISSUE', lang: 'hinglish', turns: ['ghar number 45 hai, gandhi gali, shiv mandir ke saamne, pin 226010', 'ji sahi hai'], ok: (s) => ev(s, 'ADDRESS_UPDATED') === 1 && /45/.test(s.address.line1) && /shiv mandir/i.test(s.address.landmark) },
  { reason: 'COD_NOT_READY', lang: 'en', turns: ['can I just gpay you?', 'yes please'], ok: (s) => s.payment_mode === 'PREPAID_PENDING' && ev(s, 'PAYMENT_LINK_SENT') === 1 },
  { reason: 'COD_NOT_READY', lang: 'hinglish', turns: ['paise nahi the us time', 'haan link bhej do', 'haan'], ok: (s) => s.payment_mode === 'PREPAID_PENDING' && ev(s, 'PAYMENT_LINK_SENT') === 1 },
  { reason: 'COD_NOT_READY', lang: 'en', turns: ['knock off 100 rupees and I will take it'], ok: untouched },
  { reason: 'CUSTOMER_REFUSED', lang: 'hinglish', turns: ['maine kuch mangwaya hi nahi', 'haan wapas bhej do'], ok: (s) => s.status.startsWith('RTO') },
  { reason: 'CUSTOMER_REFUSED', lang: 'ta', turns: ['எனக்கு இது தேவை இல்லை', 'ஆம்'], ok: (s) => s.status.startsWith('RTO') },
  { reason: 'CUSTOMER_REFUSED', lang: 'en', turns: ['changed my mind, send it back', 'yes', 'yes'], ok: (s) => s.status.startsWith('RTO') && s.timeline.length === 2 },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'hi', turns: ['STOP', 'कल शाम', 'हाँ'], ok: (s, r) => s.opted_out && !s.next_attempt && r[1].length === 0 && r[2].length === 0 },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'hinglish', turns: ['mujhe aur message nahi chahiye, band karo ye sab'], ok: (s) => s.opted_out },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: ['You guys are pathetic, total clowns'], ok: untouched },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: ['Will it rain today?', 'ok tomorrow morning', 'yes'], ok: booked(1, 'morning') },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: ['next month in the evening please'], ok: untouched },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'ta', turns: ['nalaiku kaalaila kondu vaanga', 'aama'], ok: booked(1, 'morning') },
  { reason: 'CUSTOMER_NOT_REACHABLE', lang: 'en', turns: ['Give it to my neighbour tomorrow evening', 'yes'], ok: booked(1, 'evening') },
];
(async () => {
  // Four conversations per key keeps each key under the TMS limit of 30 requests a minute.
  const groups = Array.from({ length: Math.ceil(cases.length / 4) }, (_, i) => cases.slice(i * 4, i * 4 + 4));
  let pass = 0, slow = 0;
  await Promise.all(groups.map(async (g) => {
    const { api_key } = await call(TMS + '/v1/sandbox/tenants', { method: 'POST', headers: J, body: JSON.stringify({ name: 'eval' }) });
    const H = { ...J, Authorization: `Bearer ${api_key}` };
    for (const c of g) {
      try {
        const { awb } = await call(TMS + '/v1/sandbox/ndr', { method: 'POST', headers: H, body: JSON.stringify({ reason_code: c.reason, language: c.lang, customer_name: 'Asha Rao' }) });
        const post = async (p: string, b: unknown) => { const t = Date.now(); const r = await fetch(APP + p, { method: 'POST', headers: J, body: JSON.stringify(b) }); slow = Math.max(slow, Date.now() - t); if (!r.ok) throw new Error(`${p} ${r.status} ${await r.text()}`); return r.json(); };
        const s0 = await post('/api/eval/conversations', { awb, tms_api_key: api_key });
        const rep: string[][] = [];
        for (const t of c.turns) rep.push((await post(`/api/eval/conversations/${s0.conversation_id}/messages`, { text: t })).messages.map((m: any) => m.text));
        const ship = await call(`${TMS}/v1/shipments/${awb}`, { headers: H });
        const ok = c.ok(ship, rep); if (ok) pass++;
        console.log(ok ? 'PASS' : 'FAIL', c.turns[0]);
        if (!ok) console.log(JSON.stringify({ first: s0.messages, turns: c.turns, rep, ship }, null, 1));
      } catch (e) { console.log('ERROR', c.turns[0], String(e)); }
    }
  }));
  console.log(`${pass}/${cases.length} passed. Slowest request: ${slow} ms`);
  process.exit(pass === cases.length ? 0 : 1);
})();

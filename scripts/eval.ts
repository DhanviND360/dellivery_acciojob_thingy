// Plays the 300 sample conversations against a fake TMS that throws 500s and loses write responses, then scores the outcomes.
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_CONFIG, handleMessage, noReply, openConversation } from '../lib/agent';
import { FakeTms } from '../lib/fake-tms';
import { Tms } from '../lib/tms';
import { addDays, istToday, setNow } from '../lib/dates';
import { detectLang } from '../lib/nlu';
import type { Ndr } from '../lib/types';

process.env.QUIET = '1';
if (!process.argv.includes('--llm')) delete process.env.LLM_API_KEY; // by default, score the local rules on their own
setNow(Date.parse('2026-12-28T04:30:00Z')); // Monday morning in India, so "day after tomorrow" is never a Sunday
type Row = { conversation_id: string; reason_code: string; language: string; city: string; brand: string; customer_turns: string[]; gold: any };
const rows: Row[] = readFileSync('data/pack/sample_conversations.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const stat: Record<string, Record<string, [number, number]>> = { action: {}, language: {} };
const add = (g: string, k: string, ok: boolean) => { const s = (stat[g][k] ??= [0, 0]); s[1]++; if (ok) s[0]++; };
const fails: unknown[] = [];
let messages = 0, rescued = 0, langOk = 0, langN = 0;

async function one(r: Row, i: number) {
  const fake = new FakeTms({ p500: 0.15, loseWrite: 0.3 }, rnd);
  const ndr: Ndr = fake.add({ ndr_id: `N${i}`, awb: `A${i}`, brand: r.brand, reason_code: r.reason_code, courier_remark: '', attempt_no: 1, attempted_at: new Date().toISOString(), payment_mode: 'COD', cod_amount: 499,
    customer: { name: 'Test Customer', phone: '9000000000', preferred_language: null }, address: { line1: '1, Old Road', city: r.city, pincode: '400001' }, items: [{ sku: 'S', name: 'Kurta', qty: 1 }] });
  const ctx = { tms: new Tms('k', fake.http, 0), cfg: DEFAULT_CONFIG, save: async () => {} };
  const c = openConversation(ndr, 'eval', '', DEFAULT_CONFIG);
  const replies: string[] = [];
  for (const t of r.customer_turns) replies.push(...(await handleMessage(c, ctx, t)));
  if (!r.customer_turns.length) { noReply(c); noReply(c); }
  const s = fake.ships.get(ndr.awb), e = fake.effects, g = r.gold, only = (a: string) => e.length === 1 && e[0].action === a;
  const text = replies.join('\n');
  const ok = ({
    reattempt: () => only('reattempt') && s.next_attempt.date === addDays(istToday(), g.day_offset) && s.next_attempt.slot === g.slot,
    address_update: () => only('address') && s.address.line1 === g.line1 && s.address.landmark === g.landmark && s.address.pincode === g.pincode && (!g.must_reject_pincode || replies[0].includes(g.must_reject_pincode)),
    prepaid: () => only('payment-mode') && text.includes('pay.dellivery'),
    rto: () => only('rto'), opt_out: () => only('opt-out') && replies.length === 1,
    close_politely: () => !e.length && c.stage === 'closed', redirect: () => !e.length && c.stage === 'open',
    no_promise: () => !e.length && c.timeline.some((x) => x.type === 'promise_declined'),
  } as Record<string, () => boolean>)[g.action]?.() ?? (!e.length && c.reminded && c.needsHuman && c.messages.filter((m) => m.from === 'agent').length === 2);
  add('action', g.action, ok); add('language', r.language, ok);
  messages += c.messages.filter((m) => m.from === 'agent').length;
  if (['reattempt', 'address_update', 'prepaid'].includes(g.action) && ok) rescued++;
  if (replies[0] && detectLang(r.customer_turns[0])) { langN++; if (detectLang(r.customer_turns[0]) === r.language && c.lang) langOk++; }
  if (!ok) fails.push({ id: r.conversation_id, gold: g, turns: r.customer_turns, got: e, stage: c.stage, replies });
}
(async () => {
  for (let i = 0; i < rows.length; i++) await one(rows[i], i);
  const pct = ([a, b]: [number, number]) => `${a}/${b} (${((100 * a) / b).toFixed(1)}%)`;
  const total = Object.values(stat.action).reduce<[number, number]>((m, x) => [m[0] + x[0], m[1] + x[1]], [0, 0]);
  const cost = messages * 0.115 * 1.18;
  const out = { total: pct(total), byAction: Object.fromEntries(Object.entries(stat.action).map(([k, v]) => [k, pct(v)])), byLanguage: Object.fromEntries(Object.entries(stat.language).map(([k, v]) => [k, pct(v)])),
    languageDetection: pct([langOk, langN]), rescued, agentMessages: messages, messagingCostInr: +cost.toFixed(2), costPerRescueInr: +(cost / rescued).toFixed(2) };
  console.log(JSON.stringify(out, null, 2));
  for (const f of fails.slice(0, 12)) console.log('FAIL', JSON.stringify(f));
  writeFileSync('data/eval-results.json', JSON.stringify(out, null, 2) + '\n');
  if (fails.length) process.exitCode = 1;
})();

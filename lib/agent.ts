import { randomBytes } from 'node:crypto';
import type { Address, BrandConfig, Conversation, Draft, Lang, Ndr, Outcome, Plan, Reason, Write } from './types';
import { addDays, checkDate, dayLabel, iso, istToday, nextValid } from './dates';
import { describePlan, greeting, say, SLOT_NAME, type Key } from './copy';
import { cityForPin, understand, type Nlu } from './nlu';
import { readWithLlm } from './llm';
import { log, maskPII, shortHash } from './privacy';
import { reflects, Tms, TmsError } from './tms';

export type Ctx = { tms: Tms; cfg: BrandConfig; save: (c: Conversation) => Promise<void> };

export const DEFAULT_CONFIG: BrandConfig = {
  tone: 'friendly', languages: ['en', 'hinglish', 'hi', 'ta'],
  actions: { reschedule: true, address: true, prepaid: true, voice: true },
};

export function reasonOf(n: Pick<Ndr, 'reason_code' | 'courier_remark'>): Reason {
  const r = `${n.reason_code}`.toUpperCase();
  if (/ADDRESS|PINCODE|LANDMARK/.test(r)) return 'address';
  if (/COD|CASH|PAYMENT/.test(r)) return 'cod';
  if (/REFUS|NOT_ORDER|CANCEL|REJECT/.test(r)) return 'refused';
  if (/FUTURE|RESCHED|LATER/.test(r)) return 'future';
  return 'unreachable';
}
const prefLang = (p: string | null): Lang | null => {
  const s = (p ?? '').toLowerCase();
  return s.startsWith('hing') ? 'hinglish' : s.startsWith('hi') ? 'hi' : s.startsWith('ta') ? 'ta' : s.startsWith('en') ? 'en' : null;
};
const event = (c: Conversation, type: string, detail = '') => {
  c.timeline.push({ at: iso(), type, detail: maskPII(detail, [c.ndr.customer.name]) });
  log(type, { awb: c.awb, detail });
};
const vars = (c: Conversation) => ({
  name: c.ndr.customer.name?.split(' ')[0] ?? '', brand: c.ndr.brand, item: c.ndr.items?.[0]?.name ?? 'parcel',
  cod: String(c.ndr.cod_amount ?? ''), link: c.paymentLink ?? '',
});
const send = (c: Conversation, text: string) => { c.messages.push({ at: iso(), from: 'agent', text }); return text; };

export function openConversation(ndr: Ndr, source: Conversation['source'], tmsKeyEnc: string, cfg: BrandConfig): Conversation {
  const pref = prefLang(ndr.customer?.preferred_language ?? null);
  const lang = pref && cfg.languages.includes(pref) ? pref : 'en';
  const c: Conversation = {
    id: 'c_' + randomBytes(12).toString('hex'), source, awb: ndr.awb, tmsKeyEnc, ndr, reason: reasonOf(ndr),
    lang, langFromCustomer: false, stage: 'open', asking: null, draft: {}, plan: null, applied: {}, rev: 0, writes: [],
    outcome: null, unclear: 0, needsHuman: false, takeover: false, call: null, reminded: false, lastCustomerAt: null,
    createdAt: iso(), updatedAt: iso(), resolvedAt: null, messages: [], timeline: [], llm: { calls: 0, inr: 0 },
  };
  c.timeline.push({ at: ndr.attempted_at, type: 'delivery_failed', detail: `${ndr.reason_code}: ${ndr.courier_remark}` });
  if (c.reason === 'address') c.draft.wantAddress = true;
  c.asking = c.reason === 'address' ? 'address' : c.reason === 'cod' || c.reason === 'refused' ? 'choice' : 'day';
  send(c, greeting(lang, c.reason, vars(c), cfg, !pref));
  event(c, 'customer_contacted', `First message in ${lang}`);
  return c;
}

const resolve = (c: Conversation, o: Outcome) => { c.outcome = o; c.resolvedAt ??= iso(); };

/* ------------------------------------------------------------------ writes */

// The key is saved before we call the TMS, so every retry (even after a crash) uses the same one and can't book twice.
// If we run out of retries, we read the shipment to see whether the write went through.
async function commit(c: Conversation, ctx: Ctx, w: Write): Promise<'done' | 'pending' | 'rejected'> {
  try {
    const s = await ctx.tms.write(c.awb, w.action, w.body, w.key);
    if (!reflects(s, w.action, w.body)) throw new TmsError(0, 'MISMATCH', 'TMS state does not show the write');
    if (s.payment_link) c.paymentLink = s.payment_link;
    w.status = 'done';
  } catch (e) {
    if (!(e instanceof TmsError)) throw e;
    if (e.uncertain) {
      const s = await ctx.tms.request<Awaited<ReturnType<Tms['shipment']>>>(`/v1/shipments/${encodeURIComponent(c.awb)}`, { budgetMs: 6000 }).catch(() => null);
      if (s && reflects(s, w.action, w.body)) { w.status = 'done'; if (s.payment_link) c.paymentLink = s.payment_link; }
      else { w.error = e.code; event(c, 'tms_write_pending', `${w.action}: ${e.code}`); return 'pending'; }
    } else if (e.code === 'OPTED_OUT' && w.action === 'opt-out') w.status = 'done';
    else { w.status = 'rejected'; w.error = e.code; event(c, 'tms_write_rejected', `${w.action}: ${e.code}`); return 'rejected'; }
  }
  const detail = w.action === 'reattempt' ? `${w.body.date} ${w.body.slot}` : w.action === 'address' ? `pincode ${w.body.pincode}` : '';
  event(c, { reattempt: 'reattempt_scheduled', address: 'address_updated', 'payment-mode': 'prepaid_link_sent', rto: 'rto_confirmed', 'opt-out': 'opted_out' }[w.action], detail);
  return 'done';
}
function newWrite(c: Conversation, action: Write['action'], body: Write['body']): Write {
  const id = `${action}:${c.rev}`;
  const w: Write = { id, action, body, key: `ndr-${c.id}-${c.rev}-${action}-${shortHash(JSON.stringify(body))}`, status: 'pending' };
  c.writes.push(w);
  return w;
}

async function applyPlan(c: Conversation, ctx: Ctx, plan: Plan): Promise<string> {
  c.rev++;
  const ws: Write[] = [];
  if (plan.rto) ws.push(newWrite(c, 'rto', { reason: plan.rto.reason }));
  if (plan.address) ws.push(newWrite(c, 'address', { ...plan.address, landmark: plan.address.landmark ?? '' }));
  if (plan.prepaid) ws.push(newWrite(c, 'payment-mode', { mode: 'prepaid' }));
  if (plan.reattempt) ws.push(newWrite(c, 'reattempt', { ...plan.reattempt, note: 'Confirmed by customer on chat' }));
  await ctx.save(c);
  c.plan = null;
  const l = c.lang;
  const ok: Plan = {};
  for (const w of ws) {
    const r = await commit(c, ctx, w);
    if (r === 'rejected') {
      for (const x of ws) if (x.status === 'pending') x.status = 'rejected'; // never run the rest of a plan that changed
      c.stage = 'open';
      const pre = describeDone(c, ok);
      if (w.error === 'OPTED_OUT') { c.stage = 'opted_out'; resolve(c, 'opt_out'); return ''; }
      const retry = w.error === 'NOT_SERVICEABLE' ? ((c.draft.pincode = undefined), (c.asking = 'pincode'), say(l, 'noService', { pin: String(w.body.pincode) }))
        : w.error === 'BAD_ADDRESS' ? ((c.draft.line1 = undefined), (c.asking = 'address'), say(l, 'badLine'))
        : w.error === 'SUNDAY' || w.error === 'BAD_DATE' ? ((c.draft.date = undefined), (c.asking = 'day'), dayOptions(l))
        : ((c.needsHuman = true), say(l, 'human'));
      return [pre, retry].filter(Boolean).join('\n');
    }
    if (r === 'pending') {
      c.needsHuman = true; c.stage = 'done'; c.outcome ??= 'needs_human';
      await ctx.save(c);
      return [describeDone(c, ok), say(l, 'saving')].filter(Boolean).join('\n');
    }
    if (w.action === 'rto') ok.rto = plan.rto;
    if (w.action === 'address') ok.address = plan.address;
    if (w.action === 'payment-mode') ok.prepaid = true;
    if (w.action === 'reattempt') ok.reattempt = plan.reattempt;
    await ctx.save(c); // a crash between writes must not lose the ones that landed
  }
  c.applied = plan.rto ? { rto: plan.rto } : { ...c.applied, ...ok, rto: undefined };
  c.draft = {}; c.stage = 'done'; c.asking = null; c.unclear = 0; c.needsHuman = false;
  resolve(c, plan.rto ? 'rto' : plan.address ? 'address_update' : plan.prepaid ? 'prepaid' : 'reattempt');
  const lines = [describeDone(c, ok)];
  if (plan.prepaid && !plan.reattempt && c.reason === 'address' && !c.applied.address && !c.addressOk) { c.draft.wantAddress = true; c.asking = 'address'; lines.push(say(l, 'askAddress')); }
  else if (!plan.rto && !c.applied.reattempt && ctx.cfg.actions.reschedule) { c.asking = 'day'; lines.push(say(l, 'nextWhen')); }
  return lines.join('\n');
}
function describeDone(c: Conversation, p: Plan) {
  if (p.rto) return `${say(c.lang, 'done')} ${say(c.lang, 'dRto', vars(c))}`;
  const d = describePlan(c.lang, p, { addr: 'dAddr', pay: 'dPay', when: 'dWhen' }, vars(c));
  return d.length ? `${say(c.lang, 'done')} ${d.join('\n')}` : '';
}

// Retries writes we never got a clear answer for.
export async function settlePending(c: Conversation, ctx: Ctx): Promise<string | null> {
  const ws = c.writes.filter((w) => w.status === 'pending');
  if (!ws.length || c.stage === 'opted_out' && ws.every((w) => w.action !== 'opt-out')) return null;
  const ok: Plan = {};
  for (const w of ws) {
    if ((await commit(c, ctx, w)) !== 'done') break;
    if (w.action === 'rto') ok.rto = { reason: String(w.body.reason) };
    if (w.action === 'address') ok.address = w.body as unknown as Address;
    if (w.action === 'payment-mode') ok.prepaid = true;
    if (w.action === 'reattempt') ok.reattempt = { date: String(w.body.date), slot: w.body.slot as 'morning' };
  }
  if (!Object.keys(ok).length) return null;
  c.applied = { ...c.applied, ...ok };
  c.outcome = null; resolve(c, ok.rto ? 'rto' : ok.address ? 'address_update' : ok.prepaid ? 'prepaid' : 'reattempt');
  c.needsHuman = ws.some((w) => w.status === 'pending');
  return send(c, describeDone(c, ok));
}

/* ------------------------------------------------------------ conversation */

function dayOptions(l: Lang) {
  const days = [0, 1, 2, 3].map((n) => addDays(istToday(), n)).filter((d) => checkDate(d) === 'ok').map((d) => dayLabel(d, l));
  return say(l, 'options', { days: days.join(', ') });
}
const freeDays = (l: Lang, slot?: Draft['slot']) => [0, 1, 2, 3].map((n) => addDays(istToday(), n)).filter((d) => checkDate(d, slot) === 'ok').map((d) => dayLabel(d, l)).join(', ');

// Repeats the question we were on, after the customer wanders off topic.
function currentQuestion(c: Conversation): string {
  const l = c.lang;
  if (c.stage === 'confirm' && c.plan) return confirmText(c, c.plan);
  if (c.stage === 'done') return say(l, 'allSet');
  switch (c.asking) {
    case 'address': return say(l, c.draft.pincode && !c.draft.line1 ? 'askLine1' : 'askAddress');
    case 'pincode': return say(l, 'askPin');
    case 'landmark': return say(l, 'askLandmark');
    case 'slot': return c.draft.date ? say(l, 'askSlot', { day: dayLabel(c.draft.date, l) }) : say(l, 'askWhen');
    case 'choice': return c.reason === 'cod' ? say(l, 'codAsk') : say(l, 'askWhen');
    default: return say(l, 'askWhen');
  }
}
function confirmText(c: Conversation, p: Plan) {
  if (p.rto) return say(c.lang, p.rto.reason === 'not_ordered' ? 'rtoAskNotOrdered' : 'rtoAsk');
  return [say(c.lang, 'confirm'), ...describePlan(c.lang, p, { addr: 'cAddr', pay: 'cPay', when: 'cWhen' }, vars(c)), say(c.lang, 'yesNo')].join('\n');
}

// Asks for whatever is still missing. Once we have everything, asks the customer to confirm.
async function advance(c: Conversation, ctx: Ctx, note: string[] = []): Promise<string> {
  const d = c.draft, l = c.lang;
  const ask = (asking: Conversation['asking'], text: string) => { c.stage = 'open'; c.plan = null; c.asking = asking; return [...note, text].join('\n'); };
  const plan: Plan = {};

  // We asked for an address but they only mention payment or timing. Ask once more, then go with what they want.
  const noDetails = !d.line1 && !d.pincode && !d.landmark;
  if (d.wantAddress && noDetails && (d.prepaid || (d.date && d.slot && (d.addressAsked || c.addressOk)))) d.wantAddress = undefined;
  else if (d.wantAddress && noDetails) d.addressAsked = true;
  if (d.wantAddress || !noDetails) {
    const cur = c.applied.address ?? c.ndr.address;
    const remark = c.ndr.courier_remark ?? '';
    // If they send just a pincode or landmark, fix that part of the address we have.
    const fixPin = !d.line1 && d.pincode && !/house number/i.test(remark);
    const fixLandmark = !d.line1 && !d.pincode && d.landmark && /landmark/i.test(remark);
    if (!d.line1 && !fixPin && !fixLandmark) return ask('address', say(l, d.pincode ? 'askLine1' : 'askAddress'));
    if (!d.pincode && !fixLandmark) return ask('pincode', say(l, 'askPin'));
    if (d.line1 && d.landmark === undefined && !d.landmarkAsked) { d.landmarkAsked = true; return ask('landmark', say(l, 'askLandmark')); }
    const pin = d.pincode ?? cur.pincode;
    const check = await ctx.tms.pincode(pin).catch(() => null); // if the check is down, the address write still validates
    if (check && !(check.valid && check.serviceable)) {
      d.pincode = undefined;
      event(c, 'pincode_rejected', check.valid ? 'not serviceable' : 'invalid');
      return ask('pincode', say(l, check.valid ? 'noService' : 'badPin', { pin }));
    }
    if (check) event(c, 'pincode_checked', 'serviceable');
    plan.address = { line1: d.line1 ?? cur.line1, landmark: d.landmark ?? cur.landmark ?? '', city: d.city ?? cityForPin(pin) ?? cur.city, pincode: pin };
  }
  if (d.prepaid) plan.prepaid = true;
  if (d.date || d.slot) {
    if (!d.date) return ask('day', say(l, 'askDay', { slot: SLOT_NAME[l][d.slot!], days: freeDays(l, d.slot) }));
    const ok = checkDate(d.date, d.slot);
    if (ok !== 'ok') {
      note.push(say(l, ({ sunday: 'sunday', too_far: 'tooFar', past: 'past', slot_gone: 'slotGone' } as Record<string, Key>)[ok]));
      if (ok === 'too_far' || ok === 'past') { d.date = undefined; return ask('day', dayOptions(l)); }
      d.date = nextValid(d.date, d.slot); // offer the nearest day we can really do; the customer still confirms it
    }
    if (!d.slot) return ask('slot', say(l, 'askSlot', { day: dayLabel(d.date, l) }));
    plan.reattempt = { date: d.date, slot: d.slot };
  }
  if (!Object.keys(plan).length) return ask('day', say(l, 'askWhen'));
  c.stage = 'confirm'; c.plan = plan; c.asking = null;
  return [...note, confirmText(c, plan)].join('\n');
}

async function llmRead(c: Conversation, text: string, n: Nlu) {
  const r = await readWithLlm(text, [c.ndr.customer.name], c.stage === 'confirm' ? 'please confirm yes or no' : c.asking ?? 'delivery day and time');
  if (!r) return false;
  c.llm.calls++; c.llm.inr += r.inr;
  const { intent, day_offset, slot } = r.read;
  if (day_offset !== null && day_offset >= 0 && day_offset <= 60) n.date = addDays(istToday(), day_offset);
  if (slot) n.slot = slot;
  const set: Partial<Record<typeof intent, () => void>> = {
    reschedule: () => { n.wants = true; }, change_address: () => { n.wantAddress = true; }, pay_online: () => { n.prepaid = true; },
    refuse: () => { n.rto = true; }, opt_out: () => { n.optOut = true; }, abuse: () => { n.abuse = true; },
    asks_discount_or_refund: () => { n.promise = true; }, wants_human: () => { n.human = true; }, confirm_yes: () => { n.yes = true; },
    confirm_no: () => { n.no = true; }, off_topic: () => { n.offTopic = true; },
  };
  if (!set[intent] && !n.date && !n.slot) return false;
  set[intent]?.();
  return true;
}

async function decide(c: Conversation, ctx: Ctx, text: string): Promise<string> {
  const n = understand(text, c.asking ?? (c.stage === 'confirm' && c.plan?.address ? 'pincode' : null));
  const a = ctx.cfg.actions;
  const setLang = () => {
    const short = text.trim().split(/\s+/).length <= 2;
    if (n.lang && ctx.cfg.languages.includes(n.lang) && !(short && c.langFromCustomer && n.lang === 'en' && c.lang === 'hinglish')) { c.lang = n.lang; c.langFromCustomer = true; }
  };
  setLang();
  const known = () => n.optOut || n.abuse || n.promise || n.rto || n.prepaid || n.noCash || n.human || n.alreadyDone || n.identity || n.status || n.offTopic
    || n.yes || n.no || n.wants || n.thanks || n.wantAddress || n.date || n.slot || n.line1 || n.pincode || n.badPincode || n.landmark || n.anyTime || n.vagueLater;
  if (!known() && c.asking !== 'landmark' && c.asking !== 'address') await llmRead(c, text, n);
  const l = c.lang;
  const actionable = Boolean(n.date || n.slot || n.line1 || n.pincode || n.prepaid || n.rto);

  // STOP wins over everything else.
  if (n.optOut) {
    c.rev++; c.plan = null; c.draft = {}; c.asking = null; c.call = null; c.needsHuman = false;
    for (const w of c.writes) if (w.status === 'pending') w.status = 'rejected';
    c.stage = 'opted_out'; resolve(c, 'opt_out');
    const w = newWrite(c, 'opt-out', {});
    await ctx.save(c);
    await commit(c, ctx, w); // if the TMS is down it stays pending and the tick retries; we are silent either way
    return say(l, 'optOut');
  }
  if (n.abuse && !actionable && !n.promise) {
    c.plan = null; c.draft = {}; c.asking = null; c.stage = 'closed'; c.needsHuman = true;
    if (!c.applied.reattempt && !c.applied.address && !c.applied.prepaid && !c.applied.rto) resolve(c, 'closed_polite');
    event(c, 'closed_politely');
    return say(l, 'close');
  }
  if ((n.human || n.alreadyDone) && !(n.date && n.slot) && !n.line1 && !n.pincode) {
    c.needsHuman = true; c.outcome ??= 'needs_human';
    event(c, 'escalated', n.human ? 'customer asked for a person' : 'customer reports payment, receipt or damage');
    return say(l, 'human');
  }
  const note: string[] = [];
  if (n.promise) { event(c, 'promise_declined'); note.push(say(l, 'noPromise')); }

  // We are waiting for a yes or no.
  if (c.stage === 'confirm' && c.plan) {
    const p = c.plan;
    const changes = Boolean((n.date && n.date !== p.reattempt?.date) || (n.slot && n.slot !== p.reattempt?.slot) || (n.line1 && n.line1 !== p.address?.line1)
      || (n.pincode && n.pincode !== p.address?.pincode) || n.badPincode || (n.landmark && n.landmark !== p.address?.landmark) || (n.prepaid && !p.prepaid) || (n.rto && !p.rto));
    if (n.yes && !changes && !n.promise) return applyPlan(c, ctx, p);
    if (p.rto && n.rto) return applyPlan(c, ctx, p); // they insist: do not fight it
    if (p.rto && (n.no || n.wants || actionable)) { c.plan = null; c.stage = 'open'; c.draft = {}; if (!actionable) { c.asking = 'day'; return [...note, say(l, 'askWhen')].join('\n'); } }
    else if (n.no && !changes && !n.wantAddress) {
      c.plan = null; c.stage = 'open';
      if (p.reattempt && !p.address && !p.prepaid) { c.draft = {}; c.asking = 'day'; return dayOptions(l); }
      if (p.address && !p.reattempt) { c.draft = { wantAddress: true }; c.asking = 'address'; return say(l, 'askAddress'); }
      c.asking = p.prepaid && !p.address ? 'day' : c.asking; if (p.prepaid) c.draft.prepaid = undefined;
      return say(l, 'change');
    }
  }

  // They don't want the parcel.
  if (n.rto && !(n.date && n.slot && !n.notOrdered)) {
    if (c.applied.rto) return say(l, 'allSet');
    c.draft = {}; c.plan = { rto: { reason: n.notOrdered ? 'not_ordered' : 'refused' } }; c.stage = 'confirm'; c.asking = null;
    return [...note, confirmText(c, c.plan)].join('\n');
  }
  // Off topic.
  if (n.offTopic && !n.promise) { c.unclear++; return handleUnclear(c, 'offTopic'); }
  if (n.badPincode) {
    Object.assign(c.draft, { wantAddress: true, line1: n.line1 ?? c.draft.line1, landmark: n.landmark ?? c.draft.landmark, city: n.city ?? c.draft.city, pincode: undefined });
    if (n.date) c.draft.date = n.date;
    if (n.slot) c.draft.slot = n.slot;
    c.stage = 'open'; c.plan = null; c.asking = 'pincode'; event(c, 'pincode_rejected', 'invalid format');
    return [...note, say(l, 'badPin', { pin: n.badPincode })].join('\n');
  }

  if (n.addressOk) { c.addressOk = true; c.draft.wantAddress = undefined; if (c.asking === 'address') c.asking = 'day'; if (!n.date && !n.slot && c.stage !== 'done') { c.stage = 'open'; return [...note, say(l, 'askWhen')].join('\n'); } }

  // Save what they told us.
  const d = c.draft;
  let learned = false;
  const learn = (x: Partial<Draft>) => { Object.assign(d, x); learned = true; };
  if (a.address) {
    if (n.line1) learn({ line1: n.line1, wantAddress: true });
    if (n.pincode) learn({ pincode: n.pincode, wantAddress: true });
    if (n.landmark) learn({ landmark: n.landmark, wantAddress: true });
    if (n.city && (n.line1 || n.pincode)) learn({ city: n.city });
    if (n.wantAddress && !d.wantAddress) learn({ wantAddress: true });
    if (c.asking === 'landmark' && d.landmark === undefined) {
      const free = text.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (n.noLandmark) learn({ landmark: '' });
      else if (!n.date && !n.slot && !n.yes && !n.promise && !n.prepaid && !n.identity && !n.status && !n.vagueLater && free.length > 2) learn({ landmark: free });
    }
  } else if (n.line1 || n.wantAddress) { c.needsHuman = true; c.outcome ??= 'needs_human'; event(c, 'escalated', 'address change not allowed for this brand'); return say(l, 'human'); }
  if (n.prepaid) {
    if (!a.prepaid) note.push(say(l, 'noPrepaid')), (learned = true);
    else if (!c.applied.prepaid) learn({ prepaid: true });
  }
  if (a.reschedule) {
    if (n.date) learn({ date: n.date });
    if (n.slot) learn({ slot: n.slot });
    if (n.anyTime && !d.date) learn({ date: nextValid(addDays(istToday(), 1)), slot: d.slot ?? 'morning' });
    else if (n.anyTime && d.date && !d.slot) learn({ slot: 'morning' });
  }
  // Changing only the time of a booked delivery keeps the day, and vice versa.
  if (learned && c.applied.reattempt && (n.date || n.slot)) { d.date ??= c.applied.reattempt.date; d.slot ??= c.applied.reattempt.slot; }
  if (learned) {
    c.unclear = 0;
    const same = c.applied.reattempt && d.date === c.applied.reattempt.date && d.slot === c.applied.reattempt.slot && !d.wantAddress && !d.prepaid;
    if (same) { c.draft = {}; c.stage = 'done'; return [...note, describeDone(c, { reattempt: c.applied.reattempt })].join('\n'); } // already booked: say so, write nothing
    return advance(c, ctx, note);
  }
  if (note.length) { c.asking = 'choice'; c.stage = c.stage === 'done' ? 'done' : 'open'; c.plan = null; return [...note, say(l, 'noPromiseAsk')].join(' '); }
  if (n.identity) return `${say(l, 'identity')}\n${currentQuestion(c)}`;
  if (n.status) return c.applied.reattempt ? describeDone(c, { reattempt: c.applied.reattempt }) : `${say(l, 'status', vars(c))}\n${currentQuestion(c)}`;
  if (n.noCash) {
    if (!a.prepaid) return say(l, 'askWhen');
    c.asking = 'choice'; c.draft = { prepaid: true }; c.plan = { prepaid: true }; c.stage = 'confirm';
    return say(l, 'codAsk');
  }
  if (c.stage === 'done') return n.wants || n.no ? ((c.asking = 'day'), say(l, 'change')) : say(l, c.asking === 'day' && !c.applied.rto && !n.thanks ? 'nextWhen' : 'allSet');
  if (n.yes && c.asking === 'choice' && c.reason === 'cod' && a.prepaid) { d.prepaid = true; return advance(c, ctx); }
  if (n.no && c.reason === 'refused' && c.asking === 'choice') { c.plan = { rto: { reason: 'refused' } }; c.stage = 'confirm'; return confirmText(c, c.plan); }
  if (n.yes || n.wants || n.vagueLater || n.no) {
    if (d.wantAddress || d.prepaid || d.date || d.slot) return advance(c, ctx);
    c.stage = 'open'; c.asking = 'day';
    return n.vagueLater ? dayOptions(l) : say(l, 'askWhen');
  }
  if (c.asking === 'address' || c.asking === 'landmark' || c.asking === 'pincode') { c.unclear++; return handleUnclear(c, 'unclear'); }
  c.unclear++;
  return handleUnclear(c, 'unclear');
}
function handleUnclear(c: Conversation, k: 'offTopic' | 'unclear') {
  if (c.unclear >= 3) {
    c.needsHuman = true; c.outcome ??= 'needs_human'; c.unclear = 0; event(c, 'escalated', 'agent could not understand');
    return say(c.lang, 'human');
  }
  return `${say(c.lang, k)}\n${currentQuestion(c)}`;
}

// One customer message in, our replies out. Returns after any TMS write is finished.
export async function handleMessage(c: Conversation, ctx: Ctx, text: string, channel: 'chat' | 'voice' = 'chat'): Promise<string[]> {
  c.messages.push({ at: iso(), from: 'customer', text, channel });
  c.lastCustomerAt = iso(); c.updatedAt = iso();
  if (c.stage === 'opted_out') { event(c, 'message_ignored', 'customer has opted out'); return []; }
  event(c, 'customer_replied', channel);
  const t = understand(text);
  if (c.takeover && !t.optOut) return []; // a person is handling this chat; STOP still works
  const reply = await decide(c, ctx, text);
  c.updatedAt = iso();
  if (!reply) return [];
  send(c, reply);
  return [reply];
}

// No answer: one reminder, then hand it to the desk.
export function noReply(c: Conversation): 'reminded' | 'escalated' | 'none' {
  if (c.stage === 'opted_out' || c.stage === 'closed' || c.stage === 'done' || c.takeover || c.needsHuman) return 'none';
  c.updatedAt = iso();
  if (!c.reminded) { c.reminded = true; send(c, say(c.lang, 'reminder', vars(c))); event(c, 'reminder_sent'); return 'reminded'; }
  c.needsHuman = true; c.outcome ??= 'needs_human'; event(c, 'escalated', 'no reply after one reminder');
  return 'escalated';
}

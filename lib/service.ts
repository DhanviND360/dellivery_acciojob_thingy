import type { BrandConfig, Conversation, Ndr, Outcome } from './types';
import { DEFAULT_CONFIG, handleMessage, noReply, openConversation, reasonOf, settlePending, type Ctx } from './agent';
import { get, hget, hset, hvals, mget, set, setnx, withLock } from './store';
import { iso, now } from './dates';
import { log, maskPII, mentionsPromise, seal, unseal } from './privacy';
import { Tms } from './tms';

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

/* ---------------------------------------------------------------- config */
export type Settings = { brands: Record<string, BrandConfig>; autopilot: boolean; reminderMinutes: number };
export const BRANDS = ['boAt', 'Bewakoof', 'Bombay Shaving Co', 'Lenskart Lite', 'Mamaearth', 'Plum', 'Snitch', 'Sugar Cosmetics', 'The Souled Store', 'Wakefit'];
export async function settings(): Promise<Settings> {
  return { brands: {}, autopilot: false, reminderMinutes: 60, ...((await get<Settings>('settings')) ?? {}) };
}
export const saveSettings = (s: Settings) => set('settings', s, 365 * 86400);
const cfgFor = (s: Settings, brand: string): BrandConfig => s.brands[brand] ?? DEFAULT_CONFIG;

/* --------------------------------------------------------- conversations */
export type Summary = {
  id: string; awb: string; brand: string; name: string; reason: Conversation['reason']; lang: Conversation['lang']; source: Conversation['source'];
  stage: Conversation['stage']; outcome: Outcome | null; needsHuman: boolean; takeover: boolean; reminded: boolean; pending: boolean; last: string; lastFrom: string;
  createdAt: string; updatedAt: string; resolvedAt: string | null; attemptedAt: string; agentMessages: number; llmInr: number; applied: string[];
};
const summary = (c: Conversation): Summary => {
  const m = c.messages[c.messages.length - 1];
  return {
    id: c.id, awb: c.awb, brand: c.ndr.brand, name: c.ndr.customer.name, reason: c.reason, lang: c.lang, source: c.source, stage: c.stage, outcome: c.outcome,
    needsHuman: c.needsHuman, takeover: c.takeover, reminded: c.reminded, pending: c.writes.some((w) => w.status === 'pending'), last: m?.text.slice(0, 90) ?? '', lastFrom: m?.from ?? '',
    createdAt: c.createdAt, updatedAt: c.updatedAt, resolvedAt: c.resolvedAt, attemptedAt: c.ndr.attempted_at, agentMessages: c.messages.filter((x) => x.from !== 'customer').length,
    llmInr: c.llm.inr, applied: Object.entries(c.applied).filter(([, v]) => v).map(([k]) => k),
  };
};
export async function save(c: Conversation) { await Promise.all([set(`conv:${c.id}`, c), hset('conv:index', c.id, summary(c))]); }
export const load = (id: string) => get<Conversation>(`conv:${id}`);
export const listConversations = async () => (await hvals<Summary>('conv:index')).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
async function mustLoad(id: string) { const c = await load(id); if (!c) throw new HttpError(404, 'conversation not found'); return c; }
const ctxFor = async (c: Conversation): Promise<Ctx> => ({ tms: new Tms(unseal(c.tmsKeyEnc)), cfg: cfgFor(await settings(), c.ndr.brand), save });

export function opsKey() {
  const k = process.env.TMS_API_KEY;
  if (!k) throw new HttpError(503, 'TMS_API_KEY is not set');
  return k;
}
export async function startConversation(awb: string, key: string, source: Conversation['source']): Promise<Conversation> {
  if (!awb || !key) throw new HttpError(400, 'awb and tms_api_key are required');
  const run = async () => {
    // One chat per shipment, whether the webhook, the poll or the desk got there first. Eval runs always start fresh.
    const existing = source === 'eval' ? null : await hget<string>('awb:conv', awb);
    if (existing) { const c = await load(existing); if (c) return c; }
    const tms = new Tms(key);
    const [ndr, ship] = await Promise.all([tms.ndr(awb), tms.shipment(awb)]);
    if (!ndr) throw new HttpError(404, 'no NDR for this awb');
    const c = openConversation(ndr, source, seal(key), cfgFor(await settings(), ndr.brand));
    if (ship.opted_out) { // never message someone who said STOP on an earlier chat
      c.messages = []; c.stage = 'opted_out'; c.outcome = 'opt_out'; c.resolvedAt = iso();
      c.timeline = [c.timeline[0], { at: iso(), type: 'not_contacted', detail: 'customer has opted out' }];
    } else {
      if (ship.next_attempt) c.applied.reattempt = ship.next_attempt;
      if (ship.payment_mode.startsWith('PREPAID')) c.applied.prepaid = true;
    }
    await save(c);
    if (source !== 'eval') await hset('awb:conv', awb, c.id);
    return c;
  };
  return source === 'eval' ? run() : withLock(`start:${awb}`, run);
}
export const customerMessage = (id: string, text: string, channel: 'chat' | 'voice' = 'chat') => withLock(id, async () => {
  const c = await mustLoad(id);
  const replies = await handleMessage(c, await ctxFor(c), text.slice(0, 1000), channel);
  await save(c);
  return { c, replies };
});

/* -------------------------------------------------------------- desk use */
const note = (c: Conversation, type: string, detail = '') => { c.timeline.push({ at: iso(), type, detail: maskPII(detail, [c.ndr.customer.name]) }); c.updatedAt = iso(); };
export const deskAction = (id: string, action: string, body: { text?: string; on?: boolean }) => withLock(id, async () => {
  const c = await mustLoad(id);
  if (c.stage === 'opted_out' && action !== 'takeover') throw new HttpError(409, 'This customer opted out. No more messages can be sent.');
  if (action === 'takeover') {
    c.takeover = Boolean(body.on); if (body.on) { c.plan = null; if (c.stage === 'confirm') c.stage = 'open'; } else c.needsHuman = false;
    note(c, body.on ? 'human_takeover' : 'handed_back_to_agent');
  } else if (action === 'message') {
    const text = String(body.text ?? '').trim();
    if (!text) throw new HttpError(400, 'Message is empty');
    if (mentionsPromise(text)) throw new HttpError(422, 'Not sent: messages cannot mention refunds, discounts or free delivery.');
    c.takeover = true; c.messages.push({ at: iso(), from: 'human', text }); note(c, 'human_replied');
  } else if (action === 'no-reply') {
    if (noReply(c) === 'none') throw new HttpError(409, 'No reminder is due on this conversation.');
  } else if (action === 'call') {
    if (!cfgFor(await settings(), c.ndr.brand).actions.voice) throw new HttpError(409, 'Voice calls are switched off for this brand.');
    c.call = 'ringing'; note(c, 'voice_call_started');
  } else throw new HttpError(404, 'unknown action');
  await save(c);
  return c;
});
export const callState = (id: string, state: 'active' | 'ended' | 'declined') => withLock(id, async () => {
  const c = await mustLoad(id);
  c.call = state === 'active' ? 'active' : null;
  if (state === 'declined') { c.needsHuman = true; c.outcome ??= 'needs_human'; }
  note(c, { active: 'voice_call_answered', ended: 'voice_call_ended', declined: 'voice_call_unanswered' }[state]);
  await save(c);
  return c;
});

/* ------------------------------------------------------------- NDR queue */
export type QueueRow = { awb: string; name: string; brand: string; reason: Conversation['reason']; remark: string; attempt: number; at: string; cod: number; lang: string | null; city: string };
const row = (n: Ndr): QueueRow => ({ awb: n.awb, name: n.customer.name, brand: n.brand, reason: reasonOf(n), remark: n.courier_remark, attempt: n.attempt_no, at: n.attempted_at, cod: n.cod_amount, lang: n.customer.preferred_language, city: n.address.city });
type SyncState = { next: number; pages: number; total: number; at: string | null };
export const syncState = async () => (await get<SyncState>('sync')) ?? { next: 1, pages: 0, total: 0, at: null };
// Fetches n pages and remembers where it stopped, so a full sync never outlives one request.
export async function syncPages(n = 4) {
  const tms = new Tms(opsKey());
  return withLock('sync', async () => {
    const s = await syncState();
    for (let i = 0; i < n; i++) {
      const r = await tms.ndrPage(s.next);
      await set(`ndrs:${s.next}`, r.data.map(row));
      s.pages = Math.max(s.pages, s.next); s.total = r.total; s.at = iso();
      if (!r.next_page) { s.pages = s.next; s.next = 1; break; }
      s.next = r.next_page;
    }
    await set('sync', s);
    return s;
  });
}
let cache: { key: string; rows: QueueRow[] } | null = null;
export async function queue(): Promise<QueueRow[]> {
  const s = await syncState();
  const key = `${s.at}:${s.pages}`;
  if (cache?.key === key) return cache.rows;
  const pages = await mget<QueueRow[]>(Array.from({ length: s.pages }, (_, i) => `ndrs:${i + 1}`));
  const rows = [...new Map(pages.flatMap((p) => p ?? []).map((r) => [r.awb, r])).values()].sort((a, b) => (a.at < b.at ? 1 : -1));
  cache = { key, rows };
  return rows;
}

/* --------------------------------------------------------------- metrics */
const MSG_INR = Number(process.env.INR_PER_MESSAGE || 0.1357); // Meta India utility rate, 0.115 plus 18% GST
export const RESCUED: Outcome[] = ['reattempt', 'address_update', 'prepaid'];
const RESOLVED: Outcome[] = [...RESCUED, 'rto', 'opt_out', 'closed_polite'];
export async function metrics(includeEval = false) {
  const all = (await listConversations()).filter((c) => includeEval || c.source !== 'eval');
  const contacted = all.filter((c) => c.agentMessages > 0);
  const is = (os: Outcome[]) => (c: Summary) => Boolean(c.outcome && os.includes(c.outcome));
  const resolved = contacted.filter(is(RESOLVED)), rescued = contacted.filter(is(RESCUED));
  const mins = (c: Summary) => (Date.parse(c.resolvedAt ?? c.updatedAt) - Date.parse(c.createdAt)) / 60000;
  const times = resolved.map(mins).sort((a, b) => a - b);
  const median = times.length ? (times[Math.floor((times.length - 1) / 2)] + times[Math.ceil((times.length - 1) / 2)]) / 2 : null;
  const cost = contacted.reduce((s, c) => s + c.agentMessages * MSG_INR + c.llmInr, 0);
  const group = (k: (c: Summary) => string) => {
    const g: Record<string, { contacted: number; rescued: number; rto: number }> = {};
    for (const c of contacted) { const x = (g[k(c)] ??= { contacted: 0, rescued: 0, rto: 0 }); x.contacted++; if (is(RESCUED)(c)) x.rescued++; if (c.outcome === 'rto') x.rto++; }
    return g;
  };
  const outcomes: Record<string, number> = {};
  for (const c of contacted) { const k = c.outcome ?? 'in_progress'; outcomes[k] = (outcomes[k] ?? 0) + 1; }
  return {
    contacted: contacted.length, resolved: resolved.length, rescued: rescued.length, rto: contacted.filter(is(['rto'])).length,
    rescuedPct: contacted.length ? (100 * rescued.length) / contacted.length : null, medianMinutes: median,
    needsHuman: contacted.filter((c) => c.needsHuman).length, costInr: cost, costPerRescue: rescued.length ? cost / rescued.length : null,
    savedInr: rescued.length * 175, byReason: group((c) => c.reason), byLang: group((c) => c.lang), outcomes,
  };
}

/* ------------------------------------------------------------ background */
// Background work: poll the TMS, finish stuck writes, send reminders. The open console calls this every 30 seconds, and a daily cron calls it too.
export async function tick() {
  if (!(await setnx('tick', '1', 15000))) return { skipped: true };
  const s = await settings();
  const out = { reminded: 0, escalated: 0, settled: 0, started: 0 };
  // Keep polling the TMS a page at a time. The webhook drops events, so we never rely on it alone.
  if (process.env.TMS_API_KEY && (await syncState()).at) await syncPages(1).catch((e) => log('sync_error', { message: String(e) }));
  const due = (await listConversations()).filter((c) => c.source !== 'eval' || c.pending);
  for (const x of due.filter((c) => c.pending).slice(0, 3))
    await withLock(x.id, async () => { const c = await mustLoad(x.id); if (await settlePending(c, await ctxFor(c))) out.settled++; await save(c); }).catch((e) => log('tick_error', { message: String(e) }));
  const stale = (c: Summary) => c.lastFrom === 'agent' && !c.needsHuman && !c.takeover && ['open', 'confirm'].includes(c.stage) && now() - Date.parse(c.updatedAt) > s.reminderMinutes * 60000;
  for (const x of due.filter((c) => c.source !== 'eval' && stale(c)).slice(0, 20))
    await withLock(x.id, async () => { const c = await mustLoad(x.id); const r = noReply(c); if (r === 'reminded') out.reminded++; if (r === 'escalated') out.escalated++; await save(c); });
  if (s.autopilot && process.env.TMS_API_KEY) out.started = await contactNext(3);
  return out;
}
export async function contactNext(n: number) {
  const seen = new Set((await listConversations()).filter((c) => c.source !== 'eval').map((c) => c.awb));
  const next = (await queue()).filter((r) => !seen.has(r.awb)).slice(0, Math.min(n, 10));
  const done = await Promise.allSettled(next.map((r) => startConversation(r.awb, opsKey(), 'console')));
  return done.filter((d) => d.status === 'fulfilled').length;
}

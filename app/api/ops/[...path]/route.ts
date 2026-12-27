import { body, route } from '@/lib/http';
import * as s from '@/lib/service';
import { maskPhone, unseal } from '@/lib/privacy';
import { durable } from '@/lib/store';
import { Tms } from '@/lib/tms';
import { llmEnabled } from '@/lib/llm';
import type { BrandConfig, Conversation, Lang } from '@/lib/types';
export const maxDuration = 60;
type P = { path: string[] };
const view = ({ tmsKeyEnc: _k, ...c }: Conversation) => ({ ...c, ndr: { ...c.ndr, customer: { ...c.ndr.customer, phone: maskPhone(c.ndr.customer.phone) } } });

export const GET = route<P>(async (req, { path }) => {
  const q = new URL(req.url).searchParams;
  const [a, id, sub] = path;
  if (a === 'conversations' && !id) return { conversations: await s.listConversations() };
  if (a === 'conversations') {
    const c = await s.load(id);
    if (!c) throw new s.HttpError(404, 'Conversation not found');
    if (sub === 'tms') return await new Tms(unseal(c.tmsKeyEnc)).request(`/v1/shipments/${encodeURIComponent(c.awb)}`, { budgetMs: 12000 });
    return view(c);
  }
  if (a === 'metrics') return s.metrics(q.get('eval') === '1');
  if (a === 'config') return { settings: await s.settings(), brands: s.BRANDS };
  if (a === 'queue') {
    const [rows, convs, sync, m] = await Promise.all([s.queue(), s.listConversations(), s.syncState(), s.metrics()]);
    const by = new Map(convs.filter((c) => c.source !== 'eval').map((c) => [c.awb, c]));
    const inQueue = new Set(rows.map((r) => r.awb));
    // Closed NDRs leave the TMS feed, but the desk still needs to see how they ended.
    const extra = [...by.values()].filter((c) => !inQueue.has(c.awb)).map((c) => ({ awb: c.awb, name: c.name, brand: c.brand, reason: c.reason, remark: '', attempt: 0, at: c.attemptedAt, cod: 0, lang: c.lang as string | null, city: '' }));
    const status = (awb: string) => { const c = by.get(awb); return !c ? 'new' : c.needsHuman || c.takeover ? 'human' : c.outcome === 'rto' ? 'rto' : c.outcome && s.RESCUED.includes(c.outcome) ? 'rescued' : c.outcome ? 'closed' : 'active'; };
    const f = { status: q.get('status'), reason: q.get('reason'), lang: q.get('lang'), brand: q.get('brand'), text: (q.get('q') ?? '').toLowerCase(), hours: Number(q.get('hours') || 0) };
    const all = [...extra, ...rows].map((r) => { const c = by.get(r.awb); return { ...r, status: status(r.awb), id: c?.id, outcome: c?.outcome ?? null, updatedAt: c?.updatedAt ?? null, lang: c?.lang ?? r.lang }; })
      .filter((r) => (!f.status || r.status === f.status) && (!f.reason || r.reason === f.reason) && (!f.lang || r.lang === f.lang) && (!f.brand || r.brand === f.brand)
        && (!f.text || r.awb.toLowerCase().includes(f.text) || r.name.toLowerCase().includes(f.text)) && (!f.hours || Date.now() - Date.parse(r.at) < f.hours * 3600000))
      .sort((x, y) => (y.updatedAt ?? '').localeCompare(x.updatedAt ?? '') || y.at.localeCompare(x.at));
    const page = Math.max(1, Number(q.get('page') || 1));
    return { rows: all.slice((page - 1) * 25, page * 25), count: all.length, page, sync: { ...sync, loaded: rows.length }, metrics: m, env: { durable: durable(), tms: Boolean(process.env.TMS_API_KEY), llm: llmEnabled() } };
  }
  throw new s.HttpError(404, 'Not found');
});

export const POST = route<P>(async (req, { path }) => {
  const [a, id, action] = path;
  if (a === 'sync') return s.syncPages(4);
  if (a === 'tick') return s.tick();
  const b = await body<Record<string, any>>(req);
  if (a === 'start') return { id: (await s.startConversation(String(b.awb ?? ''), s.opsKey(), b.demo ? 'demo' : 'console')).id };
  if (a === 'contact-next') return { started: await s.contactNext(Number(b.count) || 5) };
  if (a === 'test-ndr') { // creates a fresh NDR in the sandbox so the full loop can be shown live
    const n = await new Tms(s.opsKey()).request<{ awb: string }>('/v1/sandbox/ndr', { method: 'POST', key: crypto.randomUUID(), body: { reason_code: b.reason_code, language: b.language, customer_name: String(b.customer_name || 'Kavya Sharma').slice(0, 40) } });
    return { awb: n.awb, id: (await s.startConversation(n.awb, s.opsKey(), 'console')).id };
  }
  if (a === 'conversations' && id && action) return view(await s.deskAction(id, action, b));
  if (a === 'config') {
    const cur = await s.settings();
    if (b.brand) {
      if (!s.BRANDS.includes(b.brand)) throw new s.HttpError(400, 'Unknown brand');
      const langs = (['en', 'hinglish', 'hi', 'ta'] as Lang[]).filter((l) => b.config?.languages?.includes(l));
      if (!langs.length) throw new s.HttpError(400, 'Choose at least one language');
      const x = b.config.actions ?? {};
      const cfg: BrandConfig = { tone: b.config.tone === 'formal' ? 'formal' : 'friendly', languages: langs, actions: { reschedule: x.reschedule !== false, address: x.address !== false, prepaid: x.prepaid !== false, voice: x.voice !== false } };
      cur.brands[b.brand] = cfg;
    }
    if (typeof b.autopilot === 'boolean') cur.autopilot = b.autopilot;
    if (Number(b.reminderMinutes) >= 1) cur.reminderMinutes = Math.min(1440, Number(b.reminderMinutes));
    await s.saveSettings(cur);
    return { settings: cur };
  }
  throw new s.HttpError(404, 'Not found');
});

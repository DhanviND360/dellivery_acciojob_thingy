import type { FetchLike } from './tms';
import type { Ndr } from './types';
import { addDays, istToday, weekday } from './dates';

// A fake TMS for tests. It behaves like the sandbox and can throw 500s or lose the response to a write that worked.
export class FakeTms {
  ships = new Map<string, any>(); ndrs = new Map<string, Ndr>(); keys = new Map<string, any>();
  effects: { awb: string; action: string; body: any }[] = []; calls = 0;
  constructor(public fail: { p500?: number; loseWrite?: number; down?: boolean } = {}, private rnd: () => number = Math.random) {}
  add(n: Ndr) {
    this.ndrs.set(n.awb, n);
    this.ships.set(n.awb, { awb: n.awb, status: 'NDR', payment_mode: 'COD', address: n.address, next_attempt: null, opted_out: false, payment_link: null });
    return n;
  }
  http: FetchLike = async (url, init) => {
    this.calls++;
    const u = new URL(url), p = u.pathname.split('/').filter(Boolean);
    const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    const err = (s: number, code: string) => out(s, { error: { code, message: code } });
    if (this.fail.down || this.rnd() < (this.fail.p500 ?? 0)) return err(500, 'INTERNAL');
    if (init.method !== 'POST') {
      if (p[1] === 'ndr') { const n = this.ndrs.get(u.searchParams.get('awb') ?? ''); return out(200, { data: n ? [n] : [], next_page: null }); }
      if (p[1] === 'pincodes') { const valid = /^[1-9]\d{5}$/.test(p[2]); return out(200, { pincode: p[2], valid, serviceable: valid && !/^(9|302001)/.test(p[2]) }); }
      const s = this.ships.get(p[2]); return s ? out(200, s) : err(404, 'NOT_FOUND');
    }
    const key = new Headers(init.headers).get('idempotency-key');
    const b = JSON.parse(String(init.body ?? '{}')), s = this.ships.get(p[2]), action = p[3];
    let res = key ? this.keys.get(key) : undefined;
    if (!res) {
      if (s.opted_out) return err(409, 'OPTED_OUT');
      if (action === 'reattempt') {
        if (b.date < istToday() || b.date > addDays(istToday(), 3)) return err(422, 'BAD_DATE');
        if (weekday(b.date) === 0) return err(422, 'SUNDAY');
        s.next_attempt = { date: b.date, slot: b.slot }; s.status = 'REATTEMPT_SCHEDULED';
      } else if (action === 'address') {
        if (!b.line1 || b.line1.length < 5) return err(422, 'BAD_ADDRESS');
        if (/^9/.test(b.pincode)) return err(422, 'NOT_SERVICEABLE');
        s.address = b;
      } else if (action === 'payment-mode') { s.payment_mode = 'PREPAID_PENDING'; s.payment_link = `https://pay.dellivery.example/${s.awb}`; }
      else if (action === 'rto') s.status = 'RTO_CONFIRMED';
      else if (action === 'opt-out') s.opted_out = true;
      this.effects.push({ awb: s.awb, action, body: b });
      res = { ...s };
      if (key) this.keys.set(key, res);
    }
    if (this.rnd() < (this.fail.loseWrite ?? 0)) return err(504, 'GATEWAY_TIMEOUT');
    return out(200, res);
  };
}

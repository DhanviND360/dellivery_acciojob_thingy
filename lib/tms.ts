import type { Address, Ndr, Slot } from './types';
import { log, shortHash } from './privacy';
import { incr } from './store';

export const TMS_BASE = () => (process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net').replace(/\/$/, '');
const LIMIT = 28; // the TMS allows 30 per minute per key; keep a margin for clock skew

export class TmsError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
  // We can't tell whether the TMS applied it.
  get uncertain() { return this.status === 0 || this.status >= 500 || this.status === 429; }
}
export type Shipment = {
  awb: string; brand?: string; status: string; payment_mode: string; cod_amount?: number; address: Address;
  next_attempt: { date: string; slot: Slot } | null; opted_out: boolean; payment_link?: string | null;
  timeline?: { at: string; event: string; detail: string }[];
};
type Opts = { method?: string; body?: unknown; key?: string; budgetMs?: number };
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Tms {
  constructor(private apiKey: string, private http: FetchLike = fetch, private backoff = 250) {}

  private async throttle(deadline: number) {
    if (this.http !== fetch) return; // test doubles are not rate limited
    for (;;) {
      const minute = Math.floor(Date.now() / 60000);
      if ((await incr(`rl:${shortHash(this.apiKey)}:${minute}`, 90)) <= LIMIT) return;
      const wait = (minute + 1) * 60000 - Date.now() + 50;
      if (Date.now() + wait > deadline) return; // let the TMS decide; a 429 is handled below
      await sleep(wait);
    }
  }

  // Retries network errors, timeouts, 5xx, 429 and broken responses, waiting a bit longer each time.
  // Retried writes always carry the same Idempotency-Key.
  async request<T>(path: string, o: Opts = {}): Promise<T> {
    const method = o.method ?? 'GET';
    if (method !== 'GET' && !o.key) throw new Error('writes need an idempotency key');
    const deadline = Date.now() + (o.budgetMs ?? 38000);
    let err = new TmsError(0, 'NETWORK', 'TMS unreachable');
    for (let attempt = 0; attempt < 8; attempt++) {
      let wait = Math.min(4000, this.backoff * 2 ** attempt) * (0.6 + Math.random() * 0.4);
      await this.throttle(deadline);
      try {
        const res = await this.http(TMS_BASE() + path, {
          method, cache: 'no-store', signal: AbortSignal.timeout(8000),
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', ...(o.key ? { 'Idempotency-Key': o.key } : {}) },
          body: o.body === undefined ? undefined : JSON.stringify(o.body),
        });
        const text = await res.text();
        let json: any = null;
        try { json = JSON.parse(text); } catch { /* truncated or empty: treated as a lost response */ }
        if (res.ok && json) return json as T;
        err = new TmsError(res.ok ? 0 : res.status, json?.error?.code ?? 'BAD_RESPONSE', json?.error?.message ?? 'Unreadable TMS response');
        if (!err.uncertain) throw err;
        if (res.status === 429) wait = Math.max(wait, Number(res.headers.get('retry-after') ?? 2) * 1000);
      } catch (e) {
        if (e instanceof TmsError && !e.uncertain) throw e;
        if (!(e instanceof TmsError)) err = new TmsError(0, 'NETWORK', (e as Error).name);
      }
      log('tms_retry', { method, attempt: attempt + 1, status: err.status, code: err.code });
      if (Date.now() + wait > deadline) break;
      await sleep(wait);
    }
    throw err;
  }

  ndrPage = (page: number) => this.request<{ data: Ndr[]; total: number; next_page: number | null }>(`/v1/ndr?status=open&page=${page}&per_page=50`);
  // Walks every page. The app itself uses ndrPage, a few pages per request.
  async *openNdrs() {
    for (let p: number | null = 1; p; ) { const r: { data: Ndr[]; next_page: number | null } = await this.ndrPage(p); yield* r.data; p = r.next_page; }
  }
  async ndr(awb: string): Promise<Ndr | null> {
    return (await this.request<{ data: Ndr[] }>(`/v1/ndr?awb=${encodeURIComponent(awb)}`)).data?.[0] ?? null;
  }
  shipment = (awb: string) => this.request<Shipment>(`/v1/shipments/${encodeURIComponent(awb)}`);
  pincode = (pin: string) => this.request<{ valid: boolean; serviceable: boolean }>(`/v1/pincodes/${encodeURIComponent(pin)}`, { budgetMs: 15000 });
  write = (awb: string, action: string, body: unknown, key: string) =>
    this.request<Shipment>(`/v1/shipments/${encodeURIComponent(awb)}/${action}`, { method: 'POST', body, key });
}

// Does the shipment already show this write?
export function reflects(s: Shipment, action: string, b: any): boolean {
  switch (action) {
    case 'reattempt': return s.next_attempt?.date === b.date && s.next_attempt?.slot === b.slot;
    case 'address': return s.address.line1 === b.line1 && s.address.pincode === b.pincode;
    case 'payment-mode': return s.payment_mode.startsWith('PREPAID');
    case 'rto': return s.status.startsWith('RTO');
    case 'opt-out': return s.opted_out;
    default: return false;
  }
}

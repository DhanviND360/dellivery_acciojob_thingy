import { DEFAULT_CONFIG, handleMessage, openConversation } from '../lib/agent';
import { FakeTms } from '../lib/fake-tms';
import { Tms } from '../lib/tms';
import { setNow } from '../lib/dates';
import type { BrandConfig, Ndr } from '../lib/types';
process.env.QUIET = '1';
delete process.env.LLM_API_KEY;
export const MONDAY = Date.parse('2026-12-28T04:30:00Z'); // 10:00 IST
export function rig(over: Partial<Ndr> = {}, o: { fail?: FakeTms['fail']; now?: number; cfg?: BrandConfig } = {}) {
  setNow(o.now ?? MONDAY);
  const fake = new FakeTms(o.fail);
  const ndr = fake.add({ ndr_id: 'N1', awb: 'A1', brand: 'Plum', reason_code: 'CUSTOMER_NOT_REACHABLE', courier_remark: '', attempt_no: 1, attempted_at: '2026-12-28T00:00:00Z', payment_mode: 'COD', cod_amount: 499,
    customer: { name: 'Kavya Sharma', phone: '9167021521', preferred_language: 'en' }, address: { line1: '108, Civil Lines', city: 'Mumbai', pincode: '400013' }, items: [{ sku: 'S', name: 'Kurta', qty: 1 }], ...over });
  const cfg = o.cfg ?? DEFAULT_CONFIG;
  const tms = new Tms('k', fake.http, 0);
  const c = openConversation(ndr, 'eval', '', cfg);
  const ctx = { tms, cfg, save: async () => {} };
  const chat = async (...ts: string[]) => { let last: string[] = []; for (const t of ts) last = await handleMessage(c, ctx, t); return last.join('\n'); };
  return { fake, ndr, c, ctx, tms, chat, acts: () => fake.effects.map((e) => e.action), ship: () => fake.ships.get('A1') };
}

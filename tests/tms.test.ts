import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers';
import { settlePending } from '../lib/agent';
import { Tms, TmsError } from '../lib/tms';
import { looksLikeAddress, maskPII, seal, unseal } from '../lib/privacy';

test('lost responses never double-book (200 runs, 60% of write responses lost)', async () => {
  for (let i = 0; i < 200; i++) {
    const r = rig({}, { fail: { p500: 0.2, loseWrite: 0.6 } });
    await r.chat('tomorrow evening', 'yes');
    assert.equal(r.acts().filter((a) => a === 'reattempt').length, 1);
  }
});
test('every response lost: read-back settles the write', async () => {
  const r = rig({}, { fail: { loseWrite: 1 } }); const m = await r.chat('tomorrow evening', 'yes');
  assert.match(m, /booked/); assert.deepEqual(r.acts(), ['reattempt']);
});
test('TMS down: customer is told the truth, tick finishes with the same key', async () => {
  const r = rig(); await r.chat('tomorrow evening'); r.fake.fail = { down: true };
  assert.match(await r.chat('yes'), /not confirmed/); assert.equal(r.c.needsHuman, true);
  const key = r.c.writes[0].key; r.fake.fail = {};
  await settlePending(r.c, r.ctx); await settlePending(r.c, r.ctx);
  assert.equal(r.c.writes[0].key, key); assert.deepEqual(r.acts(), ['reattempt']); assert.equal(r.c.outcome, 'reattempt');
});
test('4xx is not retried', async () => {
  let n = 0; const t = new Tms('k', async () => { n++; return new Response('{"error":{"code":"BAD_DATE","message":"x"}}', { status: 422 }); }, 0);
  await assert.rejects(t.write('A', 'reattempt', {}, 'k1'), (e: TmsError) => e.code === 'BAD_DATE'); assert.equal(n, 1);
});
test('429 waits for Retry-After', async () => {
  let n = 0; const t = new Tms('k', async () => (n++ ? new Response('{"ok":true}') : new Response('{}', { status: 429, headers: { 'retry-after': '1' } })), 0);
  const t0 = Date.now(); await t.request('/x'); assert.ok(Date.now() - t0 >= 990); assert.equal(n, 2);
});
test('unreadable success body is retried with the same key', async () => {
  const keys: (string | null)[] = []; const t = new Tms('k', async (_u, i) => { keys.push(new Headers(i.headers).get('idempotency-key')); return new Response(keys.length < 3 ? '{"awb":' : '{"awb":"A"}'); }, 0);
  await t.write('A', 'rto', {}, 'same'); assert.deepEqual(keys, ['same', 'same', 'same']);
});
test('writes without a key are impossible', async () => { await assert.rejects(new Tms('k', fetch).request('/x', { method: 'POST' }), /idempotency/); });
test('pagination follows next_page to the end', async () => {
  const t = new Tms('k', async (u) => { const p = Number(new URL(u).searchParams.get('page')); return new Response(JSON.stringify({ data: [{ awb: `A${p}` }], next_page: p < 3 ? p + 1 : null })); }, 0);
  const got: string[] = []; for await (const n of t.openNdrs()) got.push(n.awb); assert.deepEqual(got, ['A1', 'A2', 'A3']);
});
test('PII is masked and addresses never go to the LLM', async () => {
  const m = maskPII('I am Kavya, call 9167021521 or +91 91670 21521, a@b.com, pin 400013', ['Kavya Sharma']);
  assert.doesNotMatch(m, /Kavya|9167|21521|a@b|400013/);
  assert.ok(looksLikeAddress('Flat 302, Shanti Apartments')); assert.ok(!looksLikeAddress('maybe sometime when free'));
});
test('timeline holds no address, phone or name', async () => {
  const r = rig({ reason_code: 'ADDRESS_ISSUE' }); await r.chat('Flat 302, Shanti Apartments, near SBI ATM, 400021', 'yes');
  assert.doesNotMatch(JSON.stringify(r.c.timeline), /Shanti|400021|Kavya|9167/);
});
test('TMS keys are encrypted at rest', () => { const s = seal('tms_secret'); assert.ok(!s.includes('secret')); assert.equal(unseal(s), 'tms_secret'); });

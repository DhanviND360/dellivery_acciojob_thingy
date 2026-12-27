import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ADDRESS_BITS = /\b(?:flat|house|h\.?\s?no|plot|door|floor|tower|block|sector|street|road|nagar|colony|lane|cross|layout|apartments?|society|extension|enclave|gali|mohalla|marg)\b/i;

/** Remove phone numbers, pincodes, emails, long ids and the customer's own name. */
export function maskPII(text: string, names: string[] = []): string {
  let s = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[PHONE]')
    .replace(/\b\d{3}\s?\d{3}\b/g, '[PINCODE]')
    .replace(/\d{5,}/g, '[NUMBER]');
  for (const n of names.flatMap((x) => x.split(/\s+/)).filter((x) => x.length > 2))
    s = s.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[NAME]');
  return s;
}
// Anything that might be an address is never sent to the LLM, even masked.
export const looksLikeAddress = (t: string) =>
  ADDRESS_BITS.test(t) || /मकान|फ्लैट|गली|रोड|नगर|कॉलोनी|सेक्टर|தெரு|நகர்|சாலை|வீட்டு எண்/.test(t) || (/\d/.test(t) && t.split(',').length > 2);
export const maskPhone = (p: string) => (p ? p.slice(0, 2) + '••••••' + p.slice(-2) : '');

/** Structured log line; every string is masked first. */
export function log(event: string, data: Record<string, unknown> = {}) {
  if (process.env.QUIET === '1') return;
  const safe = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'string' && k !== 'awb' ? maskPII(v) : v]));
  console.log(JSON.stringify({ event, ...safe }));
}

const secret = () => createHash('sha256')
  .update(process.env.APP_SECRET || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || process.env.TMS_API_KEY || 'local-dev').digest();
/** TMS keys handed to us by the eval hook are encrypted at rest. */
export function seal(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', secret(), iv);
  const out = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]).toString('base64url');
}
export function unseal(blob: string) {
  const b = Buffer.from(blob, 'base64url');
  const d = createDecipheriv('aes-256-gcm', secret(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const shortHash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

const PROMISE = /\b(?:refund|discount|cash\s?back|coupon|voucher|free delivery|compensat\w*|\d+\s?(?:%|percent|rupees)\s?off|waive\w*)\b|रिफंड|छूट|डिस्काउंट|தள்ளுபடி|ரீஃபண்ட்/i;
// Stops the desk from promising money too.
export const mentionsPromise = (t: string) => PROMISE.test(t);

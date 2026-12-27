// Uses Upstash Redis if it is set up, otherwise memory. Vercel needs Redis, since requests can hit different servers.
const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const durable = () => Boolean(URL_() && TOKEN());

type Mem = { kv: Map<string, { v: string; exp: number }>; h: Map<string, Map<string, string>> };
const g = globalThis as unknown as { __ndrStore?: Mem };
const mem = (): Mem => (g.__ndrStore ??= { kv: new Map(), h: new Map() });
const live = (k: string) => {
  const e = mem().kv.get(k);
  if (e && e.exp && e.exp < Date.now()) { mem().kv.delete(k); return undefined; }
  return e;
};
async function redis<T>(...cmd: (string | number)[]): Promise<T> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(URL_(), { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(5000), headers: { Authorization: `Bearer ${TOKEN()}` }, body: JSON.stringify(cmd) });
      const j = (await r.json()) as { result: T; error?: string };
      if (j.error) throw new Error(j.error);
      return j.result;
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 100 * (i + 1))); }
  }
  throw last;
}
export async function get<T>(k: string): Promise<T | null> {
  const v = durable() ? await redis<string | null>('GET', k) : live(k)?.v ?? null;
  return v ? (JSON.parse(v) as T) : null;
}
export async function mget<T>(ks: string[]): Promise<(T | null)[]> {
  if (!ks.length) return [];
  const vs = durable() ? await redis<(string | null)[]>('MGET', ...ks) : ks.map((k) => live(k)?.v ?? null);
  return vs.map((v) => (v ? (JSON.parse(v) as T) : null));
}
export async function set(k: string, v: unknown, ttl = 30 * 86400) {
  const s = JSON.stringify(v);
  if (durable()) await redis('SET', k, s, 'EX', ttl);
  else mem().kv.set(k, { v: s, exp: Date.now() + ttl * 1000 });
}
export async function setnx(k: string, v: string, ttlMs: number): Promise<boolean> {
  if (durable()) return (await redis<string | null>('SET', k, v, 'NX', 'PX', ttlMs)) === 'OK';
  if (live(k)) return false;
  mem().kv.set(k, { v, exp: Date.now() + ttlMs });
  return true;
}
async function release(k: string, v: string) {
  if (durable()) await redis('EVAL', "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", 1, k, v);
  else if (live(k)?.v === v) mem().kv.delete(k);
}
export async function incr(k: string, ttl: number): Promise<number> {
  if (durable()) {
    const n = await redis<number>('INCR', k);
    if (n === 1) await redis('EXPIRE', k, ttl);
    return n;
  }
  const n = Number(live(k)?.v ?? 0) + 1;
  mem().kv.set(k, { v: String(n), exp: Date.now() + ttl * 1000 });
  return n;
}
export async function hset(k: string, f: string, v: unknown) {
  const s = JSON.stringify(v);
  if (durable()) { await redis('HSET', k, f, s); return; }
  if (!mem().h.has(k)) mem().h.set(k, new Map());
  mem().h.get(k)!.set(f, s);
}
export async function hget<T>(k: string, f: string): Promise<T | null> {
  const v = durable() ? await redis<string | null>('HGET', k, f) : mem().h.get(k)?.get(f) ?? null;
  return v ? (JSON.parse(v) as T) : null;
}
export async function hvals<T>(k: string): Promise<T[]> {
  const vs = durable() ? await redis<string[]>('HVALS', k) : [...(mem().h.get(k)?.values() ?? [])];
  return (vs ?? []).map((v) => JSON.parse(v) as T);
}
// Handles one message at a time per chat, even across servers.
export async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const k = `lock:${name}`;
  const token = Math.random().toString(36).slice(2);
  const t0 = Date.now();
  while (!(await setnx(k, token, 65000))) {
    if (Date.now() - t0 > 50000) throw new Error('conversation is busy');
    await new Promise((r) => setTimeout(r, 80));
  }
  try { return await fn(); } finally { await release(k, token); }
}

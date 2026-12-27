import { HttpError } from './service';
import { log } from './privacy';
import { TmsError } from './tms';
type P = Record<string, string | string[]>;
/** Wraps a route: JSON in, JSON out, and errors that say what went wrong without leaking internals. */
export const route = <T extends P>(fn: (req: Request, params: T) => Promise<unknown>) =>
  async (req: Request, ctx: { params: Promise<T> }) => {
    try { return Response.json(await fn(req, await ctx.params), { headers: { 'Cache-Control': 'no-store' } }); } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      if (e instanceof TmsError) return Response.json({ error: e.uncertain ? 'The TMS is not responding. Try again.' : `TMS: ${e.message}` }, { status: e.uncertain ? 502 : e.status });
      log('error', { message: String((e as Error)?.message ?? e) });
      return Response.json({ error: 'Something went wrong' }, { status: 500 });
    }
  };
export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try { const b = await req.json(); if (b && typeof b === 'object') return b as T; } catch { /* handled below */ }
  throw new HttpError(400, 'Send a JSON body');
}
export const requireEval = () => { if (process.env.EVAL_HOOKS_ENABLED !== 'true') throw new HttpError(404, 'Not found'); };

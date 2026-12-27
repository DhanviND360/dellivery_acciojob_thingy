import { durable } from '@/lib/store';
import { llmEnabled } from '@/lib/llm';
export const dynamic = 'force-dynamic';
export const GET = () => Response.json({ ok: true, storage: durable() ? 'redis' : 'memory (set KV_REST_API_URL and KV_REST_API_TOKEN on Vercel)', tms_key: Boolean(process.env.TMS_API_KEY), llm: llmEnabled() ? 'on' : 'off (local rules only)', eval_hooks: process.env.EVAL_HOOKS_ENABLED === 'true' });

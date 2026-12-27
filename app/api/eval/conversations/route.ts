import { body, requireEval, route } from '@/lib/http';
import { startConversation } from '@/lib/service';
export const maxDuration = 60;
export const POST = route(async (req) => {
  requireEval();
  const b = await body<{ awb?: string; tms_api_key?: string }>(req);
  const c = await startConversation(String(b.awb ?? ''), String(b.tms_api_key ?? ''), 'eval');
  return { conversation_id: c.id, messages: c.messages.map((m) => ({ text: m.text })) };
});

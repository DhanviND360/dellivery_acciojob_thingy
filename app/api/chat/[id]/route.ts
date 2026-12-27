import { body, route } from '@/lib/http';
import { callState, customerMessage, HttpError, load } from '@/lib/service';
import type { Conversation } from '@/lib/types';
export const maxDuration = 60;
/** What the customer's phone may see: messages only. The unguessable id is the credential. */
const view = (c: Conversation) => ({ brand: c.ndr.brand, lang: c.lang, call: c.call, optedOut: c.stage === 'opted_out', messages: c.messages.map(({ at, from, text }) => ({ at, from: from === 'customer' ? 'me' : from, text })) });
export const GET = route<{ id: string }>(async (_r, { id }) => {
  const c = await load(id);
  if (!c) throw new HttpError(404, 'Chat not found');
  return view(c);
});
export const POST = route<{ id: string }>(async (req, { id }) => {
  const b = await body<{ text?: string; channel?: string; call?: string }>(req);
  if (b.call === 'active' || b.call === 'ended' || b.call === 'declined') return view(await callState(id, b.call));
  if (typeof b.text !== 'string' || !b.text.trim()) throw new HttpError(400, 'text is required');
  const { c, replies } = await customerMessage(id, b.text, b.channel === 'voice' ? 'voice' : 'chat');
  return { ...view(c), replies };
});

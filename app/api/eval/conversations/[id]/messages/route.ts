import { body, requireEval, route } from '@/lib/http';
import { customerMessage, HttpError } from '@/lib/service';
export const maxDuration = 60;
export const POST = route<{ id: string }>(async (req, { id }) => {
  requireEval();
  const { text } = await body<{ text?: string }>(req);
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'text is required');
  const { replies } = await customerMessage(id, text);
  return { messages: replies.map((t) => ({ text: t })) };
});

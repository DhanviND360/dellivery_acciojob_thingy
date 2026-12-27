import { body, route } from '@/lib/http';
import { HttpError, opsKey, startConversation } from '@/lib/service';
export const maxDuration = 60;
// We only take the AWB from the webhook and read the rest from the TMS, so a fake call can't feed us bad data.
export const POST = route(async (req) => {
  const b = await body<any>(req);
  const awb = b.awb ?? b.data?.awb ?? b.ndr?.awb ?? b.payload?.awb;
  if (!awb) throw new HttpError(400, 'awb is required');
  return { conversation_id: (await startConversation(String(awb), opsKey(), 'webhook')).id };
});

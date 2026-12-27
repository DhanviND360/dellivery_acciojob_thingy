import { route } from '@/lib/http';
import { HttpError, syncPages, tick } from '@/lib/service';
export const maxDuration = 60;
export const GET = route(async (req) => {
  if (process.env.CRON_SECRET && req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) throw new HttpError(401, 'Unauthorized');
  if (process.env.TMS_API_KEY) await syncPages(4);
  return tick();
});

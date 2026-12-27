import { NextResponse, type NextRequest } from 'next/server';
/** Optional password for the desk. Customer chat, eval hooks and webhooks stay reachable. */
export function proxy(req: NextRequest) {
  const pw = process.env.OPS_PASSWORD;
  if (!pw) return NextResponse.next();
  const [, b64] = (req.headers.get('authorization') ?? '').split(' ');
  let given = '';
  try { given = atob(b64 ?? '').split(':').slice(1).join(':'); } catch { /* malformed header */ }
  if (given === pw) return NextResponse.next();
  return new NextResponse('Sign in required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Dellivery ops"' } });
}
export const config = { matcher: ['/console/:path*', '/chats/:path*', '/analytics/:path*', '/settings/:path*', '/api/ops/:path*'] };

'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
/** Polls while the tab is visible; ignores answers that arrive after the URL changed. */
export function usePoll<T = any>(path: string | null, ms = 4000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const cur = useRef(path); cur.current = path;
  const refresh = useCallback(async () => {
    if (!path) return;
    try { const d = await api<T>(path); if (cur.current === path) { setData(d); setError(''); } } catch (e) { if (cur.current === path) setError((e as Error).message); }
  }, [path]);
  useEffect(() => { setData(null); setError(''); refresh(); const t = setInterval(() => { if (!document.hidden) refresh(); }, ms); return () => clearInterval(t); }, [refresh, ms]);
  return { data, error, refresh, setData };
}
export const Logo = () => <span className="logo"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M3 3h9a9 9 0 0 1 0 18H3v-6h4v2h5a5 5 0 0 0 0-10H3z" /><path fill="currentColor" d="M3 9.500h8v4H3z" /></svg>Dellivery</span>;
const I = { console: 'M4 20V10m6 10V4m6 16v-7m4 7H2', chats: 'M4 5h16v11H9l-5 4z', analytics: 'M3 17l6-6 4 4 8-9', settings: 'M4 7h10m4 0h2M4 17h2m4 0h10M14 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0M6 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0' };
export function Shell({ children }: { children: React.ReactNode }) {
  const p = usePathname();
  useEffect(() => { const f = () => { if (!document.hidden) api('/api/ops/tick', {}).catch(() => {}); }; f(); const t = setInterval(f, 30000); return () => clearInterval(t); }, []);
  const nav = [['/console', 'Ops Console', I.console], ['/chats', 'Chats', I.chats], ['/analytics', 'Analytics', I.analytics], ['/settings', 'Settings', I.settings]];
  return <div className="shell"><nav className="side" aria-label="Main"><Link href="/"><Logo /></Link>
    {nav.map(([h, l, d]) => <Link key={h} href={h} className={'nav' + (p.startsWith(h) ? ' on' : '')} aria-current={p.startsWith(h) ? 'page' : undefined}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>{l}</Link>)}
    <div className="foot">NDR Rescue pilot</div></nav><main className="main">{children}</main></div>;
}
export const REASON: Record<string, string> = { unreachable: 'Customer unreachable', address: 'Wrong address', cod: 'Cash not ready', refused: 'Refused or not ordered', future: 'Asked for later' };
export const LANG: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };
export const STATUS: Record<string, [string, string]> = { new: ['Not contacted', ''], active: ['In progress', 'blue'], human: ['Needs human', 'amber'], rescued: ['Rescued', 'green'], rto: ['RTO', 'red'], closed: ['Closed', ''] };
export const OUTCOME: Record<string, string> = { reattempt: 'Rescheduled', address_update: 'Address updated', prepaid: 'Switched to prepaid', rto: 'RTO confirmed', opt_out: 'Opted out', closed_polite: 'Closed politely', needs_human: 'Needs human', in_progress: 'In progress' };
export const Pill = ({ s }: { s: string }) => { const [t, c] = STATUS[s] ?? [s, '']; return <span className={`pill ${c}`}>{t}</span>; };
export function ago(iso: string | null) {
  if (!iso) return '';
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const inr = (n: number | null | undefined) => (n == null ? '–' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: n < 100 ? 2 : 0 })}`);
/** self = whose bubbles sit on the right. */
export function Bubbles({ messages, self }: { messages: { at: string; from: string; text: string; channel?: string }[]; self: 'desk' | 'customer' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const e = ref.current; if (e) e.scrollTop = e.scrollHeight; }, [messages.length]);
  return <div className="chat" ref={ref} aria-live="polite">{messages.map((m, i) => {
    const cust = m.from === 'customer' || m.from === 'me', out = self === 'customer' ? cust : !cust;
    return <div key={i} className={`b ${out ? 'out' : 'in'} ${m.from === 'human' ? 'human' : ''}`}>
      {self === 'desk' && !cust && <span className="who">{m.from === 'human' ? 'Desk' : 'Agent'}</span>}{m.from === 'human' && self === 'customer' && <span className="who">Dellivery support</span>}
      {m.text.split(/(https?:\/\/\S+)/).map((x, j) => (/^https?:/.test(x) ? <u key={j}>{x}</u> : x))}<time>{m.channel === 'voice' ? 'voice, ' : ''}{clock(m.at)}</time></div>;
  })}</div>;
}
/** Median minutes, readable. */
export const mins = (n: number | null | undefined) => (n == null ? '–' : n < 1 ? '< 1 min' : n < 120 ? `${Math.round(n)} min` : `${(n / 60).toFixed(1)} h`);

'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ago, api, inr, LANG, mins, Pill, REASON, Shell, STATUS, usePoll } from '@/components/ui';

export default function Console() {
  const router = useRouter();
  const [f, setF] = useState({ q: '', status: '', reason: '', lang: '', hours: '' });
  const [page, setPage] = useState(1), [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const [t, setT] = useState({ reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'hi' });
  const { data: d, error, refresh } = usePoll(`/api/ops/queue?${new URLSearchParams({ ...f, page: String(page) })}`);
  const put = (k: string, v: string) => { setF({ ...f, [k]: v }); setPage(1); };
  const run = async (name: string, fn: () => Promise<unknown>) => { setBusy(name); setErr(''); try { await fn(); await refresh(); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); } };
  const sync = () => run('sync', async () => { for (let i = 0; i < 12; i++) { const s = await api('/api/ops/sync', {}); await refresh(); if (s.next === 1) break; } });
  const auto = useRef(false);
  useEffect(() => { if (d && d.env.tms && !d.sync.at && !auto.current) { auto.current = true; sync(); } });
  const m = d?.metrics, S = (k: string, all: string, o: Record<string, string>) => <select className="input" value={(f as any)[k]} onChange={(e) => put(k, e.target.value)}><option value="">{all}</option>{Object.entries(o).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return <Shell>
    <div className="head"><h1>Ops Console</h1><span className="pill green">Live</span><span className="muted small">{d ? `${d.sync.loaded.toLocaleString('en-IN')} of ${d.sync.total.toLocaleString('en-IN')} open NDRs loaded${d.sync.at ? `, ${ago(d.sync.at)}` : ''}` : ''}</span><span className="grow" />
      <button className="btn" disabled={!!busy} onClick={sync}>{busy === 'sync' ? 'Syncing from TMS…' : 'Sync TMS'}</button>
      <button className="btn dark" disabled={!!busy || !d?.sync.loaded} onClick={() => run('next', () => api('/api/ops/contact-next', { count: 5 }))}>{busy === 'next' ? 'Contacting…' : 'Contact next 5'}</button></div>
    {d && !d.env.tms && <div className="note warn">Set TMS_API_KEY to load shipments.</div>}
    {d && !d.env.durable && <div className="note warn small">Data is held in memory and is lost on restart. Connect Upstash Redis before relying on this deployment.</div>}
    {(err || error) && <div className="note err" role="alert">{err || error}</div>}
    <div className="tiles">{[['Contacted', m?.contacted], ['Resolved', m?.resolved], ['Rescued', m ? `${m.rescued}${m.rescuedPct != null ? ` (${m.rescuedPct.toFixed(0)}%)` : ''}` : null], ['RTO confirmed', m?.rto], ['Needs human', m?.needsHuman], ['Time to resolve', mins(m?.medianMinutes)], ['Cost per rescue', inr(m?.costPerRescue)]].map(([l, v]) => <div className="card tile" key={l as string}><span>{l}</span><b className="num">{v ?? '–'}</b></div>)}</div>
    <div className="cols"><div className="filters">
      <label>Search<input className="input" placeholder="AWB or name" value={f.q} onChange={(e) => put('q', e.target.value)} /></label>
      <label>Status{S('status', 'All', Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v[0]])))}</label><label>Reason{S('reason', 'All', REASON)}</label><label>Language{S('lang', 'All', LANG)}</label>
      <label>Failed attempt{S('hours', 'Any time', { '24': 'Last 24 hours', '72': 'Last 3 days' })}</label>
      <div className="card pad" style={{ display: 'grid', gap: 8, padding: 12 }}><b>Try it live</b><span className="muted small">Creates a new failed delivery in the sandbox and messages the customer.</span>
        <select className="input" aria-label="Failure reason" value={t.reason_code} onChange={(e) => setT({ ...t, reason_code: e.target.value })}><option value="CUSTOMER_NOT_REACHABLE">Unreachable</option><option value="ADDRESS_ISSUE">Wrong address</option><option value="COD_NOT_READY">Cash not ready</option><option value="CUSTOMER_REFUSED">Refused</option></select>
        <select className="input" aria-label="Language" value={t.language} onChange={(e) => setT({ ...t, language: e.target.value })}><option value="hi">Hindi</option><option value="en">English</option><option value="ta">Tamil</option></select>
        <button className="btn dark" disabled={!!busy || !d?.env.tms} onClick={() => run('test', async () => { const r = await api('/api/ops/test-ndr', t); router.push(`/console/${r.id}`); })}>{busy === 'test' ? 'Creating…' : 'Create NDR'}</button></div></div>
      <div className="card tablewrap"><table><thead><tr><th>AWB</th><th>Customer</th><th>Brand</th><th>Reason</th><th>Status</th><th>Last update</th><th><span className="small">Action</span></th></tr></thead><tbody>
        {d?.rows.map((r: any) => <tr key={r.awb}><td className="num">{r.awb}</td><td>{r.name}</td><td>{r.brand}</td><td title={r.remark}>{REASON[r.reason]}</td><td><Pill s={r.status} /></td><td className="muted">{r.updatedAt ? ago(r.updatedAt) : `failed ${ago(r.at)}`}</td>
          <td>{r.id ? <button className="btn sm" onClick={() => router.push(`/console/${r.id}`)}>View</button> : <button className="btn sm" disabled={!!busy} onClick={() => run(r.awb, () => api('/api/ops/start', { awb: r.awb }))}>{busy === r.awb ? 'Contacting…' : 'Contact'}</button>}</td></tr>)}</tbody></table>
        {!d && !error && <div className="empty">Loading shipments…</div>}{d && !d.rows.length && <div className="empty">{busy === 'sync' ? 'Loading open NDRs from the TMS…' : d.sync.loaded ? 'No shipments match these filters.' : 'No shipments yet. Sync the TMS to load them.'}</div>}
        {d && d.count > 25 && <div className="pad" style={{ display: 'flex', gap: 10, alignItems: 'center', borderTop: '1px solid var(--line)' }}><button className="btn sm" disabled={page < 2} onClick={() => setPage(page - 1)}>Previous</button><span className="muted num">{(page - 1) * 25 + 1}–{Math.min(page * 25, d.count)} of {d.count.toLocaleString('en-IN')}</span><button className="btn sm" disabled={page * 25 >= d.count} onClick={() => setPage(page + 1)}>Next</button></div>}
      </div></div></Shell>;
}

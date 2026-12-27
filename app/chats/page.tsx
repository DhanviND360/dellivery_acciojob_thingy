'use client';
import { useState } from 'react';
import { DeskChat, type Conv } from '@/components/desk';
import { ago, Pill, Shell, usePoll } from '@/components/ui';
const st = (c: any) => (c.needsHuman || c.takeover ? 'human' : c.outcome === 'rto' ? 'rto' : ['reattempt', 'address_update', 'prepaid'].includes(c.outcome) ? 'rescued' : c.outcome ? 'closed' : 'active');
export default function Chats() {
  const [id, setId] = useState<string | null>(null), [q, setQ] = useState(''), [mine, setMine] = useState(false);
  const { data, error } = usePoll('/api/ops/conversations');
  const { data: c, setData } = usePoll<Conv>(id ? `/api/ops/conversations/${id}` : null, 2500);
  const rows = (data?.conversations ?? []).filter((x: any) => (!mine || st(x) === 'human') && (x.awb + x.name).toLowerCase().includes(q.toLowerCase()));
  return <Shell><div className={`inbox card ${id ? 'open' : ''}`}><div className="list"><div className="pad" style={{ display: 'grid', gap: 8 }}><h1>Chats</h1><input className="input" aria-label="Search chats" placeholder="Search AWB or name" value={q} onChange={(e) => setQ(e.target.value)} /><label className="small" style={{ display: 'flex', gap: 6 }}><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Needs human only</label></div>
    {error && <div className="note err" style={{ margin: 12 }}>{error}</div>}
    {rows.map((x: any) => <button key={x.id} className={`item ${x.id === id ? 'on' : ''}`} onClick={() => setId(x.id)}><div className="row"><b>{x.name}</b><span className="muted small">{ago(x.updatedAt)}</span></div><div className="last">{x.last}</div><div className="row" style={{ marginTop: 5 }}><span className="muted small">{x.awb}</span><Pill s={st(x)} /></div></button>)}
    {data && !rows.length && <div className="empty">{data.conversations.length ? 'No chats match.' : 'No chats yet. Contact a customer from the Ops Console.'}</div>}</div>
    {c ? <DeskChat key={c.id} c={c} onChange={setData} head={<><button className="btn sm" onClick={() => setId(null)} aria-label="Close chat">←</button><b>{c.ndr.customer.name}</b></>} /> : <div className="pane"><div className="empty">{id ? 'Loading…' : 'Select a chat.'}</div></div>}</div></Shell>;
}

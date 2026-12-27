'use client';
import { useState } from 'react';
import { api, Bubbles, LANG } from './ui';
import type { Conversation } from '@/lib/types';
export type Conv = Omit<Conversation, 'tmsKeyEnc'>;
/** Conversation pane with takeover, shared by Chats and the shipment page. */
export function DeskChat({ c, onChange, head }: { c: Conv; onChange: (c: Conv) => void; head?: React.ReactNode }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const act = async (a: string, b: unknown = {}) => { setBusy(true); setErr(''); try { onChange(await api<Conv>(`/api/ops/conversations/${c.id}/${a}`, b)); return true; } catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); } };
  const out = c.stage === 'opted_out', open = !out && !['done', 'closed'].includes(c.stage) && !c.takeover && !c.needsHuman;
  return <div className="pane card" style={{ overflow: 'hidden', minHeight: 420 }}>
    <div className="pad" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderBottom: '1px solid var(--line)' }}>
      {head}<span className="muted small">{LANG[c.lang]}</span><span style={{ flex: 1 }} />
      <a className="btn sm" href={`/chat/${c.id}`} target="_blank" rel="noreferrer">Customer view</a>
      {open && <button className="btn sm" disabled={busy} onClick={() => act('no-reply')}>{c.reminded ? 'No reply: send to desk' : 'Send reminder'}</button>}
      {!out && c.stage !== 'done' && <button className="btn sm" disabled={busy || c.call !== null} onClick={() => act('call')}>{c.call === 'active' ? 'On call' : c.call ? 'Ringing' : 'Voice call'}</button>}
      {!out && <button className={`btn sm ${c.takeover ? '' : 'dark'}`} disabled={busy} onClick={() => act('takeover', { on: !c.takeover })}>{c.takeover ? 'Hand back to agent' : 'Take over'}</button>}
    </div>
    <Bubbles messages={c.messages} self="desk" />
    <div>{err && <div className="note err" role="alert" style={{ margin: 10 }}>{err}</div>}
      {out ? <div className="compose muted">This customer opted out. No more messages can be sent.</div> :
        <form className="compose" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await act('message', { text }))) setText(''); }}>
          <input className="input" aria-label="Message to customer" placeholder={c.takeover ? 'Type a message' : 'Sending a message takes over from the agent'} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn dark" disabled={busy || !text.trim()}>Send</button></form>}</div>
  </div>;
}

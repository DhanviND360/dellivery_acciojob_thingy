'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { DeskChat, type Conv } from '@/components/desk';
import { clock, OUTCOME, REASON, Shell, usePoll } from '@/components/ui';
const EV: Record<string, [string, string?]> = {
  delivery_failed: ['Delivery failed', 'bad'], customer_contacted: ['Customer contacted'], customer_replied: ['Customer replied', 'dim'], pincode_checked: ['Pincode checked'], pincode_rejected: ['Pincode rejected', 'warn'],
  address_updated: ['Address updated in TMS'], reattempt_scheduled: ['Re-attempt scheduled in TMS'], prepaid_link_sent: ['Switched to prepaid in TMS'], rto_confirmed: ['RTO confirmed in TMS', 'warn'], opted_out: ['Customer opted out', 'warn'],
  promise_declined: ['Discount or refund request declined', 'warn'], closed_politely: ['Closed politely', 'warn'], escalated: ['Sent to the desk', 'warn'], reminder_sent: ['Reminder sent', 'dim'], human_takeover: ['Desk took over', 'warn'], handed_back_to_agent: ['Handed back to agent'], human_replied: ['Desk replied', 'dim'],
  tms_write_pending: ['TMS write waiting to be confirmed', 'warn'], tms_write_rejected: ['TMS rejected the write', 'bad'], voice_call_started: ['Voice call started', 'dim'], voice_call_answered: ['Voice call answered'], voice_call_ended: ['Voice call ended', 'dim'], voice_call_unanswered: ['Voice call not answered', 'warn'], message_ignored: ['Message received after opt-out', 'dim'], not_contacted: ['Not contacted', 'warn'],
};
function Timeline({ c }: { c: Conv }) { return <ul className="tl">{c.timeline.map((e, i) => <li key={i} className={EV[e.type]?.[1] ?? ''}><b>{EV[e.type]?.[0] ?? e.type}</b>{e.detail && !['customer_replied'].includes(e.type) && <div className="muted small">{e.detail}</div>}<div className="muted small">{new Date(e.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, {clock(e.at)}</div></li>)}</ul>; }
export default function Detail() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState('chat');
  const { data: c, error, setData } = usePoll<Conv>(`/api/ops/conversations/${id}`, 3000);
  const { data: t, error: te } = usePoll(tab === 'tms' ? `/api/ops/conversations/${id}/tms` : null, 30000);
  if (!c) return <Shell>{error ? <div className="note err">{error}</div> : <div className="empty">Loading…</div>}</Shell>;
  const state = c.takeover ? ['Desk is replying', 'amber'] : c.needsHuman ? ['Needs human', 'amber'] : c.outcome ? [OUTCOME[c.outcome], c.outcome === 'rto' ? 'red' : ['opt_out', 'closed_polite'].includes(c.outcome) ? '' : 'green'] : ['In progress', 'blue'];
  return <Shell><Link href="/console" className="muted">← Back</Link><div className="head" style={{ marginTop: 6 }}><h1>AWB {c.awb}</h1><span className={`pill ${state[1]}`}>{state[0]}</span></div>
    <div className="tabs" role="tablist">{[['chat', 'Conversation'], ['timeline', 'Timeline'], ['tms', 'TMS details']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
    <div className="detail"><div style={{ minWidth: 0 }}>{tab === 'chat' && <div style={{ display: 'grid', height: 'calc(100dvh - 190px)', minHeight: 420 }}><DeskChat c={c} onChange={setData} /></div>}
      {tab === 'timeline' && <div className="card pad"><Timeline c={c} /></div>}
      {tab === 'tms' && <div className="card pad">{te ? <div className="note err">{te}</div> : !t ? 'Reading the shipment from the TMS…' : <><dl className="kv"><dt>Status</dt><dd>{t.status}</dd><dt>Next attempt</dt><dd>{t.next_attempt ? `${t.next_attempt.date}, ${t.next_attempt.slot}` : 'None'}</dd><dt>Payment</dt><dd>{t.payment_mode}</dd><dt>Address</dt><dd>{[t.address.line1, t.address.landmark, t.address.city, t.address.pincode].filter(Boolean).join(', ')}</dd><dt>Opted out</dt><dd>{t.opted_out ? 'Yes' : 'No'}</dd></dl>
        <h2 style={{ margin: '18px 0 10px' }}>TMS events</h2><ul className="tl">{t.timeline?.map((e: any, i: number) => <li key={i}><b>{e.event}</b><div className="muted small">{e.detail}</div><div className="muted small">{clock(e.at)}</div></li>)}</ul></>}</div>}</div>
      <aside style={{ display: 'grid', gap: 16 }}><div className="card pad"><dl className="kv"><dt>Customer</dt><dd>{c.ndr.customer.name}</dd><dt>Phone</dt><dd>{c.ndr.customer.phone}</dd><dt>Brand</dt><dd>{c.ndr.brand}</dd><dt>Item</dt><dd>{c.ndr.items?.[0]?.name}</dd><dt>COD</dt><dd>₹{c.ndr.cod_amount}</dd><dt>Reason</dt><dd>{REASON[c.reason]}</dd><dt>Courier said</dt><dd>{c.ndr.courier_remark}</dd><dt>Outcome</dt><dd><b>{c.outcome ? OUTCOME[c.outcome] : 'Not yet'}</b></dd></dl></div>
        {tab !== 'timeline' && <div className="card pad" style={{ maxHeight: 420, overflow: 'auto' }}><h2 style={{ marginBottom: 12 }}>Timeline</h2><Timeline c={c} /></div>}</aside></div></Shell>;
}

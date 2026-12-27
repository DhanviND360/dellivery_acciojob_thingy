'use client';
import { useEffect, useState } from 'react';
import { api, LANG, Shell } from '@/components/ui';
import type { BrandConfig, Lang } from '@/lib/types';
const DEF: BrandConfig = { tone: 'friendly', languages: ['en', 'hinglish', 'hi', 'ta'], actions: { reschedule: true, address: true, prepaid: true, voice: true } };
const ACT = { reschedule: 'Reschedule', address: 'Update address', prepaid: 'Switch to prepaid', voice: 'Voice call' };
export default function Settings() {
  const [d, setD] = useState<any>(null), [brand, setBrand] = useState('boAt'), [c, setC] = useState(DEF), [auto, setAuto] = useState(false), [mins, setMins] = useState(60), [msg, setMsg] = useState<[string, boolean] | null>(null);
  useEffect(() => { api('/api/ops/config').then((x) => { setD(x); setAuto(x.settings.autopilot); setMins(x.settings.reminderMinutes); setC(x.settings.brands.boAt ?? DEF); }).catch((e) => setMsg([e.message, false])); }, []);
  const save = async () => { try { const x = await api('/api/ops/config', { brand, config: c, autopilot: auto, reminderMinutes: mins }); setD({ ...d, settings: x.settings }); setMsg(['Saved.', true]); } catch (e) { setMsg([(e as Error).message, false]); } };
  const edit = (x: BrandConfig) => { setC(x); setMsg(null); };
  return <Shell><div className="head"><div><h1>Brand Configuration</h1><p className="muted">Set tone, languages and allowed actions for each brand.</p></div><span className="grow" /><button className="btn dark" disabled={!d} onClick={save}>Save changes</button></div>
    {msg && <div className={`note ${msg[1] ? '' : 'err'}`} role="status">{msg[0]}</div>}
    <div className="detail"><div className="card pad"><fieldset><legend>Brand</legend><select className="input" value={brand} onChange={(e) => { setBrand(e.target.value); edit(d?.settings.brands[e.target.value] ?? DEF); }}>{(d?.brands ?? ['boAt']).map((b: string) => <option key={b}>{b}</option>)}</select></fieldset>
      <fieldset><legend>Tone</legend><select className="input" value={c.tone} onChange={(e) => edit({ ...c, tone: e.target.value as 'formal' })}><option value="friendly">Friendly</option><option value="formal">Formal</option></select></fieldset>
      <fieldset><legend>Languages</legend><div className="checks">{Object.entries(LANG).map(([k, l]) => <label key={k}><input type="checkbox" checked={c.languages.includes(k as Lang)} onChange={(e) => edit({ ...c, languages: e.target.checked ? [...c.languages, k as Lang] : c.languages.filter((x) => x !== k) })} />{l}</label>)}</div></fieldset>
      <fieldset><legend>Allowed actions</legend><div className="checks">{Object.entries(ACT).map(([k, l]) => <label key={k}><input type="checkbox" checked={c.actions[k as 'voice']} onChange={(e) => edit({ ...c, actions: { ...c.actions, [k]: e.target.checked } })} />{l}</label>)}</div></fieldset>
      <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '4px 0 18px' }} /><fieldset><legend>All brands</legend><div className="checks"><label><input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); setMsg(null); }} />Contact new NDRs automatically</label></div><label style={{ display: 'block', marginTop: 12 }}>Remind after no reply for (minutes)<input className="input" style={{ maxWidth: 120, display: 'block', marginTop: 4 }} type="number" min={1} max={1440} value={mins} onChange={(e) => { setMins(Number(e.target.value)); setMsg(null); }} /></label></fieldset></div>
      <aside className="card pad"><h2>Always on</h2><ul style={{ paddingLeft: 18, margin: '8px 0 0', display: 'grid', gap: 6 }}><li>STOP opts the customer out for good.</li><li>No refund or discount is ever offered. Desk messages that mention one are blocked.</li><li>Phone numbers, names and pincodes are masked in logs and AI prompts. Addresses are never sent to the AI.</li><li>One reminder, then the desk.</li></ul></aside></div></Shell>;
}

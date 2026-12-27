'use client';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, Bubbles, usePoll } from '@/components/ui';
const VOICE: Record<string, string> = { en: 'en-IN', hinglish: 'hi-IN', hi: 'hi-IN', ta: 'ta-IN' };
const QUICK: Record<string, string[]> = { en: ['Tomorrow evening', 'Yes, correct', 'I want to pay online', "I didn't order this", 'STOP'], hinglish: ['Kal shaam ko bhej do', 'Haan sahi hai', 'Online pay karna hai', 'Order nahi kiya', 'STOP'], hi: ['कल शाम को भेज दीजिए', 'हाँ, सही है', 'ऑनलाइन भुगतान करना है', 'मैंने ऑर्डर नहीं किया', 'STOP'], ta: ['நாளை மாலை வாருங்கள்', 'ஆம், சரி', 'ஆன்லைனில் செலுத்தலாமா?', 'ஆர்டர் செய்யவில்லை', 'STOP'] };
const spoken = (t: string) => t.replace(/https?:\/\/\S+/g, '').replace(/[^\p{L}\p{M}\p{N}\s.,?₹:'-]/gu, ' ');

/** The bonus voice call: same agent, same rules, spoken through the browser. */
function Call({ d, id, onData }: { d: any; id: string; onData: (x: any) => void }) {
  const [on, setOn] = useState(false), [cap, setCap] = useState(''), [state, setState] = useState(''), [typed, setTyped] = useState('');
  const rec = useRef<any>(null), alive = useRef(false);
  const last = () => [...d.messages].reverse().find((m: any) => m.from !== 'me')?.text ?? '';
  const speak = (t: string, lang: string) => { setCap(t); speechSynthesis?.cancel(); const u = new SpeechSynthesisUtterance(spoken(t)); u.lang = VOICE[lang]; const v = speechSynthesis.getVoices().find((x) => x.lang.replace('_', '-') === u.lang); if (v) u.voice = v; u.rate = .95; setState('Speaking'); u.onend = u.onerror = () => { if (alive.current) setState('Your turn'); }; speechSynthesis.speak(u); };
  const say = async (text: string) => { setState('Thinking'); try { const x = await api(`/api/chat/${id}`, { text, channel: 'voice' }); onData(x); if (x.replies.length) speak(x.replies.join(' '), x.lang); else setState(''); if (x.optedOut) setTimeout(() => end('ended'), 5000); } catch (e) { setState((e as Error).message); } };
  const listen = () => { const R = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition; if (!R) { setState('This browser has no speech input. Type your answer.'); return; } speechSynthesis.cancel(); const r = new R(); rec.current = r; r.lang = VOICE[d.lang]; r.onresult = (e: any) => say(e.results[0][0].transcript); r.onerror = (e: any) => setState(e.error === 'not-allowed' ? 'Microphone is blocked. Type your answer.' : 'Did not hear that. Try again.'); r.start(); setState('Listening'); };
  const end = async (call: string) => { alive.current = false; speechSynthesis?.cancel(); rec.current?.abort?.(); setOn(false); onData(await api(`/api/chat/${id}`, { call })); };
  useEffect(() => () => { alive.current = false; window.speechSynthesis?.cancel(); }, []);
  if (!on) return <div className="call" role="dialog" aria-label="Incoming call"><div className="av" style={{ width: 84, height: 84, fontSize: 34 }}>D</div><h1>Dellivery</h1><p>Incoming call about your {d.brand} parcel</p><div style={{ display: 'flex', gap: 14 }}><button className="btn end" onClick={() => end('declined')}>Decline</button><button className="btn" onClick={async () => { alive.current = true; setOn(true); speak(last(), d.lang); await api(`/api/chat/${id}`, { call: 'active' }).catch(() => {}); }}>Answer</button></div></div>;
  return <div className="call" role="dialog" aria-label="Voice call"><h1>Dellivery</h1><span>{state}</span><div className="cap">{cap}</div><button className="btn" onClick={listen}>Tap to speak</button>
    <form style={{ display: 'flex', gap: 8, width: '100%', color: '#141c24' }} onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { say(typed); setTyped(''); } }}><input className="input" aria-label="Type instead" placeholder="Or type your answer" value={typed} onChange={(e) => setTyped(e.target.value)} /><button className="btn alt">Send</button></form><button className="btn end" onClick={() => end('ended')}>End call</button></div>;
}
export default function Phone() {
  const { id } = useParams<{ id: string }>();
  const { data: d, error, setData } = usePoll(`/api/chat/${id}`, 2500);
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const send = async (t: string) => { if (!t.trim() || busy) return; setBusy(true); setErr(''); setText(''); setData((x: any) => ({ ...x, messages: [...x.messages, { at: new Date().toISOString(), from: 'me', text: t }] })); try { setData(await api(`/api/chat/${id}`, { text: t })); } catch (e) { setErr((e as Error).message); setText(t); } finally { setBusy(false); } };
  if (!d) return <div className="empty">{error || 'Loading chat…'}</div>;
  return <div className="phone"><div className="top"><div className="av">D</div><div><b>Dellivery</b><div className="small">{busy ? 'typing…' : `About your ${d.brand} order`}</div></div></div><Bubbles messages={d.messages} self="customer" />
    <div>{err && <div className="note err" role="alert" style={{ margin: 10 }}>{err}</div>}<div className="quick">{QUICK[d.lang].map((q) => <button key={q} className="btn sm" disabled={busy} onClick={() => send(q)}>{q}</button>)}</div>
      <form className="compose" onSubmit={(e) => { e.preventDefault(); send(text); }}><input className="input" aria-label="Message" placeholder="Type a message" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn dark" disabled={busy || !text.trim()}>Send</button></form></div>
    {d.call && <Call d={d} id={id} onData={setData} />}</div>;
}

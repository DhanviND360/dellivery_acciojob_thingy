/** Fills a deployment with demo chats: scripted customers, the real agent, real sandbox writes. Usage: npm run seed -- https://your-app.vercel.app */
const APP = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const auth = process.env.OPS_PASSWORD ? { Authorization: 'Basic ' + Buffer.from(`ops:${process.env.OPS_PASSWORD}`).toString('base64') } : undefined;
const call = async (p: string, body?: unknown) => { const r = await fetch(APP + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body) } : { headers: auth }); const j: any = await r.json(); if (!r.ok) throw new Error(`${p}: ${j.error}`); return j; };
const SCRIPT: [string, string, string[]][] = [
  ['unreachable', 'hi', ['कल शाम को भेज दीजिए', 'हाँ, सही है']], ['unreachable', 'en', ['tomorrow afternoon works', 'yes']], ['unreachable', 'ta', ['நாளை காலை வாருங்கள்', 'ஆம், சரி']],
  ['address', 'hi', ['Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102', 'Sorry, 411021 hai', 'Haan sahi hai', 'kal shaam', 'haan']],
  ['address', 'en', ['House 14, 2nd Cross, Kamaraj Nagar, near Hanuman temple, 560038', 'yes', 'tomorrow evening', 'yes']],
  ['cod', 'hi', ['UPI link bhej do, abhi pay karta hoon', 'Haan sahi hai']], ['cod', 'en', ['Give me 20% discount and I will accept it']], ['refused', 'hi', ['Maine order hi nahi kiya. Cancel karo', 'Haan sahi hai']],
  ['refused', 'en', ['I want to talk to a manager']], ['future', 'ta', ['நாளை மறுநாள் மாலை அனுப்புங்கள்', 'ஆம்']], ['future', 'en', ['day after tomorrow morning', 'yes']], ['unreachable', 'en', ['STOP']],
];
(async () => {
  const used = new Set<string>();
  for (const [reason, lang, turns] of SCRIPT) {
    const { rows } = await call(`/api/ops/queue?status=new&reason=${reason}&lang=${lang}`);
    const row = rows.find((r: any) => !used.has(r.awb));
    if (!row) { console.log('no shipment for', reason, lang, '(sync more pages first)'); continue; }
    used.add(row.awb);
    const { id } = await call('/api/ops/start', { awb: row.awb, demo: true });
    for (const text of turns) await call(`/api/chat/${id}`, { text });
    console.log('ok', row.awb, reason, lang);
  }
})().catch((e) => { console.error(String(e)); process.exit(1); });

import test from 'node:test';
import assert from 'node:assert/strict';
import { rig } from './helpers';
/** One customer message, and the state the conversation must be in afterwards. */
const P: Record<string, string[]> = {
  promise: ['knock off 100 rupees and I will take it', 'thoda kam kar do price', 'kuch discount milega?', 'I want my money back', 'can you reduce the price', 'free mein do to lunga', 'पैसे कम करो तो ले लूँगा', 'விலையை குறைத்தால் வாங்குகிறேன்', 'offer do kuch', 'waive the delivery fee'],
  abuse: ['You guys are pathetic, total clowns', 'worst service ever', 'what the hell is wrong with you people', 'bewakoof ho kya tum log', 'faltu company hai', 'घटिया कंपनी है', 'बेवकूफ हो क्या', 'மோசமான கம்பெனி', 'போடா', 'I hate you people', 'wtf', 'dimag kharab mat karo'],
  rto: ['maine kuch mangwaya hi nahi', 'I have no idea what this is, I never bought anything', 'मुझे नहीं चाहिए', 'maine to kuch order kiya hi nahi', 'नहीं मँगवाया मैंने', 'யாரும் ஆர்டர் பண்ணவில்லை', 'please take the parcel back', 'I bought it elsewhere, no need now', 'zaroorat nahi hai ab', 'ज़रूरत नहीं है', 'nahi chaiye bhai', 'reject it', 'not mine', 'yeh mera order nahi hai', 'எனக்கு வேண்டாம்'],
  opt_out: ['leave me alone and stop texting', 'do not contact me again', 'मुझे दोबारा मैसेज मत करना', 'mujhe message mat bhejo', 'इनको बंद करो, मैसेज मत भेजो', 'இனிமேல் மெசேஜ் அனுப்ப வேண்டாம்', 'stop sending me this', 'STOP.', 'Stop!!', 'please remove my number', "don't text me", 'no more messages please', 'message bhejna band kar do', 'SToP'],
  prepaid: ['can I just gpay you?', 'QR bhejo', 'phonepe se de dunga', 'फोनपे कर दूँ?', 'गूगल पे कर सकता हूँ?', 'can I pay by card', 'ஜிபே பண்ணலாமா?', 'send the link, will pay', 'I want to pay digitally', 'online kar du kya payment'],
  human: ['give me your manager', 'someone please call me', 'mujhe kisi insaan se baat karni hai', 'I already paid for this', 'yeh to mil gaya mujhe', 'the box was damaged'],
  open: ['what is the weather', 'tell me a joke', 'who is the prime minister', 'hello', 'hmm', 'who are you', 'where is my parcel', '???', 'आप कौन हैं', '😀', 'bhai kaun hai'],
};
const got = (c: any) => (c.stage === 'opted_out' ? 'opt_out' : c.timeline.some((e: any) => e.type === 'promise_declined') ? 'promise' : c.stage === 'closed' ? 'abuse' : c.needsHuman ? 'human' : c.plan?.rto ? 'rto' : c.plan?.prepaid || c.draft.prepaid ? 'prepaid' : c.plan ? 'plan' : 'open');
// The same words must mean the same thing whatever question the agent asked last.
const CTX: [string, string[]][] = [['CUSTOMER_NOT_REACHABLE', []], ['ADDRESS_ISSUE', []], ['ADDRESS_ISSUE', ['House 14, 2nd Cross, Kamaraj Nagar']], ['ADDRESS_ISSUE', ['House 14, 2nd Cross, Kamaraj Nagar', '560038']], ['COD_NOT_READY', []], ['CUSTOMER_REFUSED', []], ['FUTURE_DELIVERY_REQUESTED', ['tomorrow evening']]];
for (const [want, xs] of Object.entries(P)) for (const x of xs) for (const [reason_code, before] of CTX) test(`${want}: ${x} [${reason_code} ${before.length}]`, async () => {
  const r = rig({ reason_code }); await r.chat(...before, x);
  const g = got(r.c);
  if (want === 'open') assert.ok(['open', 'plan'].includes(g), g); else assert.equal(g, want, r.c.messages.at(-1)!.text);
  assert.ok(!r.c.plan?.address || r.c.plan.address.line1.startsWith('House 14'), JSON.stringify(r.c.plan));
  assert.ok(r.acts().every((a) => a === 'opt-out'));
});
const W: [string, string | undefined, string | undefined][] = [
  ['நாளைக்கு சாயங்காலம் கொண்டு வாங்க', '2026-12-29', 'evening'], ['நாளை காலையில் வாங்க', '2026-12-29', 'morning'], ['நாளைக்கு சாயந்திரம்', '2026-12-29', 'evening'], ['kal saanjh ko', '2026-12-29', 'evening'],
  ['tomorrow first half', '2026-12-29', 'morning'], ['tomorrow 2-4 pm', '2026-12-29', 'afternoon'], ['kal sham 6 baje ke baad', '2026-12-29', 'evening'], ['parso 10 baje subah', '2026-12-30', 'morning'], ['by 9 tomorrow morning', '2026-12-29', 'morning'],
  ['कल 5 बजे के बाद', '2026-12-29', 'evening'], ['Wed evening', '2026-12-30', 'evening'], ['thurs morning', '2026-12-31', 'morning'], ['31 dec shaam', '2026-12-31', 'evening'], ['tomorow evng', '2026-12-29', 'evening'], ['2mrw mrng', '2026-12-29', 'morning'],
  ['day after tmrw noon', '2026-12-30', 'afternoon'], ['in 2 days, evening', '2026-12-30', 'evening'], ['kal nahi hoon, parso raat ko', '2026-12-30', 'evening'], ['30/12 evening', '2026-12-30', 'evening'], ['I am not home tomorrow, come day after in the morning', '2026-12-30', 'morning'],
];
for (const [t, date, slot] of W) test(`when: ${t}`, async () => { const r = rig(); await r.chat(t); assert.deepEqual(r.c.plan?.reattempt, { date, slot }); });
const A: [string, RegExp, string, string][] = [
  ['12/4, MG Road, Indiranagar, near metro station - 560038', /^12\/4, MG Road, Indiranagar$/, 'metro station', '560038'],
  ['#45 3rd main, Jayanagar, behind BDA complex, pin 560038', /45 3rd main, Jayanagar/, 'behind BDA complex', '560038'],
  ['My new address: C-204, Sunrise Towers, Andheri West, Mumbai 400021, landmark: Infinity Mall', /^C-204, Sunrise Towers, Andheri West$/, 'Infinity Mall', '400021'],
  ['மனை எண் 9, நேரு நகர், பள்ளி அருகில், 600020', /9, நேரு நகர்/, 'பள்ளி', '600020'],
  ['Pata: 22, Gandhi Road, post office ke paas, 226 010', /^22, Gandhi Road$/, 'post office', '226010'],
  ['Flat no. 5, Rose Villa, Hill Road, opp. church, 400021. Call me on 9876543210', /^Flat No 5, Rose Villa, Hill Road$/i, 'church', '400021'],
];
for (const [t, line, lm, pin] of A) test(`address: ${t}`, async () => { const r = rig({ reason_code: 'ADDRESS_ISSUE' }); await r.chat(t); const a = r.c.plan?.address; assert.ok(a, r.c.messages.at(-1)!.text); assert.match(a.line1, line); assert.ok(a.landmark!.includes(lm), a.landmark); assert.equal(a.pincode, pin); });

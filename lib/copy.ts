import type { Address, BrandConfig, Lang, Plan, Reason, Slot } from './types';
import { dayLabel } from './dates';

// Everything the agent can say. The text is fixed, so it can't promise a refund or discount.
export const SLOT_NAME: Record<Lang, Record<Slot, string>> = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};
type T = Record<Lang, string>;
const pick = (t: T, l: Lang) => t[l];
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

const HELLO: T = {
  en: 'Hi {name}, this is the Dellivery assistant for your {brand} order ({item}, ₹{cod} cash on delivery).',
  hinglish: 'Hi {name}, main Dellivery assistant hoon, aapke {brand} order ({item}, ₹{cod} cash on delivery) ke baare mein.',
  hi: 'नमस्ते {name}, मैं Dellivery असिस्टेंट हूँ, आपके {brand} ऑर्डर ({item}, ₹{cod} कैश ऑन डिलीवरी) के बारे में।',
  ta: 'வணக்கம் {name}, உங்கள் {brand} ஆர்டர் ({item}, ₹{cod} கேஷ் ஆன் டெலிவரி) பற்றி Dellivery உதவியாளர் பேசுகிறேன்.',
};
const OPEN: Record<Reason, T> = {
  unreachable: {
    en: "Our courier couldn't reach you. When should we come again? For example: tomorrow evening.",
    hinglish: 'Courier aap tak pahunch nahi paaya. Dobara kab bhejein? Jaise: kal shaam.',
    hi: 'कूरियर आप तक नहीं पहुँच पाया। दोबारा कब भेजें? जैसे: कल शाम।',
    ta: 'கூரியரால் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரலாம்? உதாரணம்: நாளை மாலை.',
  },
  future: {
    en: 'You asked us to come another time. Which day and time suits you? For example: tomorrow evening.',
    hinglish: 'Aapne baad mein aane ko kaha tha. Kaunsa din aur time theek rahega? Jaise: kal shaam.',
    hi: 'आपने बाद में आने को कहा था। कौन सा दिन और समय ठीक रहेगा? जैसे: कल शाम।',
    ta: 'வேறு நேரத்தில் வரச் சொன்னீர்கள். எந்த நாள், எந்த நேரம் வசதி? உதாரணம்: நாளை மாலை.',
  },
  address: {
    en: "Our courier couldn't find your address. Please send your house number and street, a nearby landmark, and the 6-digit pincode.",
    hinglish: 'Courier ko aapka address nahi mila. Please ghar ka number aur street, paas ka landmark, aur 6 digit ka pincode bhejiye.',
    hi: 'कूरियर को आपका पता नहीं मिला। कृपया घर का नंबर और गली, पास का लैंडमार्क और 6 अंकों का पिनकोड भेजें।',
    ta: 'கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், 6 இலக்க பின்கோடு ஆகியவற்றை அனுப்புங்கள்.',
  },
  cod: {
    en: "The cash wasn't ready when we came. Want to pay online with a payment link, or should we come another day?",
    hinglish: 'Delivery ke time cash ready nahi tha. Kya aap payment link se online pay karna chahenge, ya hum kisi aur din aayein?',
    hi: 'डिलीवरी के समय नकद तैयार नहीं था। क्या आप पेमेंट लिंक से ऑनलाइन भुगतान करना चाहेंगे, या हम किसी और दिन आएँ?',
    ta: 'டெலிவரியின் போது பணம் தயாராக இல்லை. பேமெண்ட் லிங்க் மூலம் ஆன்லைனில் செலுத்துகிறீர்களா, அல்லது வேறு நாள் வரலாமா?',
  },
  refused: {
    en: 'The parcel was not accepted at the door. Would you still like it? Tell us a day and time, or say "return" and we will send it back.',
    hinglish: 'Parcel door par accept nahi hua. Kya aapko ab bhi chahiye? Din aur time bata dijiye, ya "return" likhiye, hum wapas bhej denge.',
    hi: 'पार्सल दरवाज़े पर स्वीकार नहीं हुआ। क्या आपको अब भी चाहिए? दिन और समय बताइए, या "वापस" लिखें, हम लौटा देंगे।',
    ta: 'பார்சல் ஏற்கப்படவில்லை. இன்னும் வேண்டுமா? நாளும் நேரமும் சொல்லுங்கள், அல்லது "ரத்து" என்று எழுதுங்கள், திருப்பி அனுப்புகிறோம்.',
  },
};
const OPTOUT_HINT: T = {
  en: 'Reply STOP to opt out.', hinglish: 'Messages band karne ke liye STOP likhiye.',
  hi: 'मैसेज बंद करने के लिए STOP लिखें।', ta: 'செய்திகளை நிறுத்த STOP என்று அனுப்புங்கள்.',
};
const ANY_LANG = 'Aap Hindi ya Hinglish mein bhi likh sakte hain. தமிழிலும் பதில் அளிக்கலாம்.';

export function greeting(l: Lang, reason: Reason, v: Record<string, string>, cfg: BrandConfig, unknownLang: boolean) {
  const r = reason === 'cod' && !cfg.actions.prepaid ? 'future' : reason === 'address' && !cfg.actions.address ? 'unreachable' : reason;
  const wave = cfg.tone === 'friendly' ? ' 👋' : '';
  return [fill(pick(HELLO, l), v) + wave, pick(OPEN[r], l), pick(OPTOUT_HINT, l) + (unknownLang ? `\n${ANY_LANG}` : '')].join('\n');
}

const M = {
  askWhen: { en: 'Which day and time should we deliver? For example: tomorrow evening.', hinglish: 'Kis din aur kis time deliver karein? Jaise: kal shaam.', hi: 'किस दिन और किस समय डिलीवर करें? जैसे: कल शाम।', ta: 'எந்த நாள், எந்த நேரம் டெலிவரி செய்யலாம்? உதாரணம்: நாளை மாலை.' },
  askSlot: { en: 'What time {day}: morning, afternoon or evening?', hinglish: '{day} ko kis time: subah, dopahar ya shaam?', hi: '{day} को किस समय: सुबह, दोपहर या शाम?', ta: '{day} எந்த நேரம்: காலை, மதியம் அல்லது மாலை?' },
  askDay: { en: 'Which day should we come in the {slot}? We can do {days}.', hinglish: '{slot} mein kis din aayein? Hum {days} ko aa sakte hain.', hi: '{slot} में किस दिन आएँ? हम {days} को आ सकते हैं।', ta: '{slot} எந்த நாள் வரலாம்? {days} வர முடியும்.' },
  sunday: { en: "We don't deliver on Sundays.", hinglish: 'Sunday ko delivery nahi hoti.', hi: 'रविवार को डिलीवरी नहीं होती।', ta: 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.' },
  tooFar: { en: 'We can only schedule up to 3 days ahead.', hinglish: 'Hum sirf agle 3 din tak ka time de sakte hain.', hi: 'हम केवल अगले 3 दिनों तक का समय दे सकते हैं।', ta: 'அடுத்த 3 நாட்களுக்குள் மட்டுமே திட்டமிட முடியும்.' },
  past: { en: 'That date has already passed.', hinglish: 'Woh date nikal chuki hai.', hi: 'वह तारीख निकल चुकी है।', ta: 'அந்தத் தேதி கடந்துவிட்டது.' },
  slotGone: { en: 'It is too late for that time today.', hinglish: 'Aaj us time ke liye der ho chuki hai.', hi: 'आज उस समय के लिए देर हो चुकी है।', ta: 'இன்று அந்த நேரத்திற்கு தாமதமாகிவிட்டது.' },
  options: { en: 'We can come on {days}. Which day and time suits you?', hinglish: 'Hum {days} ko aa sakte hain. Kaunsa din aur time theek rahega?', hi: 'हम {days} को आ सकते हैं। कौन सा दिन और समय ठीक रहेगा?', ta: '{days} வர முடியும். எந்த நாள், எந்த நேரம் வசதி?' },
  askAddress: { en: 'Please send the full address: house number and street, a nearby landmark, and the 6-digit pincode.', hinglish: 'Please poora address bhejiye: ghar ka number aur street, paas ka landmark, aur 6 digit ka pincode.', hi: 'कृपया पूरा पता भेजें: घर का नंबर और गली, पास का लैंडमार्क और 6 अंकों का पिनकोड।', ta: 'முழு முகவரியை அனுப்புங்கள்: வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், 6 இலக்க பின்கோடு.' },
  askLine1: { en: 'Thanks. What is the house number and street?', hinglish: 'Thanks. Ghar ka number aur street kya hai?', hi: 'धन्यवाद। घर का नंबर और गली क्या है?', ta: 'நன்றி. வீட்டு எண் மற்றும் தெரு என்ன?' },
  askPin: { en: 'Thanks. What is the 6-digit pincode?', hinglish: 'Thanks. 6 digit ka pincode kya hai?', hi: 'धन्यवाद। 6 अंकों का पिनकोड क्या है?', ta: 'நன்றி. 6 இலக்க பின்கோடு என்ன?' },
  askLandmark: { en: 'Is there a landmark nearby? If not, say "no landmark".', hinglish: 'Paas mein koi landmark hai? Nahi hai to "no landmark" likhiye.', hi: 'पास में कोई लैंडमार्क है? नहीं है तो "नहीं" लिखें।', ta: 'அருகில் ஏதேனும் அடையாளம் உள்ளதா? இல்லையென்றால் "இல்லை" என்று சொல்லுங்கள்.' },
  badPin: { en: 'The pincode {pin} is not valid. Please send the correct 6-digit pincode.', hinglish: 'Pincode {pin} sahi nahi hai. Please sahi 6 digit ka pincode bhejiye.', hi: 'पिनकोड {pin} सही नहीं है। कृपया सही 6 अंकों का पिनकोड भेजें।', ta: 'பின்கோடு {pin} சரியானது அல்ல. சரியான 6 இலக்க பின்கோடை அனுப்புங்கள்.' },
  noService: { en: 'Sorry, we do not deliver to pincode {pin}. Please check the pincode, or send another address where we can deliver.', hinglish: 'Sorry, pincode {pin} par hum deliver nahi karte. Pincode check kar lijiye, ya koi doosra address bhejiye.', hi: 'क्षमा करें, हम पिनकोड {pin} पर डिलीवरी नहीं करते। कृपया पिनकोड जाँच लें, या कोई दूसरा पता भेजें।', ta: 'மன்னிக்கவும், பின்கோடு {pin} பகுதிக்கு டெலிவரி இல்லை. பின்கோடை சரிபாருங்கள், அல்லது வேறு முகவரி அனுப்புங்கள்.' },
  badLine: { en: 'That address looks too short for the courier. Please send the house number and street name.', hinglish: 'Yeh address courier ke liye chhota hai. Please ghar ka number aur street ka naam bhejiye.', hi: 'यह पता कूरियर के लिए अधूरा है। कृपया घर का नंबर और गली का नाम भेजें।', ta: 'இந்த முகவரி போதுமானதாக இல்லை. வீட்டு எண் மற்றும் தெருப் பெயரை அனுப்புங்கள்.' },
  confirm: { en: 'Please confirm:', hinglish: 'Please confirm kijiye:', hi: 'कृपया पुष्टि करें:', ta: 'உறுதிப்படுத்துங்கள்:' },
  cAddr: { en: '📍 Deliver to: {addr}', hinglish: '📍 Address: {addr}', hi: '📍 पता: {addr}', ta: '📍 முகவரி: {addr}' },
  cPay: { en: '💳 Pay online with a payment link instead of cash', hinglish: '💳 Cash ki jagah payment link se online payment', hi: '💳 नकद की जगह पेमेंट लिंक से ऑनलाइन भुगतान', ta: '💳 பணத்திற்குப் பதிலாக பேமெண்ட் லிங்க் மூலம் ஆன்லைன் கட்டணம்' },
  cWhen: { en: '🚚 Delivery: {day}, {slot}', hinglish: '🚚 Delivery: {day}, {slot}', hi: '🚚 डिलीवरी: {day}, {slot}', ta: '🚚 டெலிவரி: {day}, {slot}' },
  yesNo: { en: 'Is this correct? Reply YES, or tell me what to change.', hinglish: 'Kya yeh sahi hai? HAAN likhiye, ya bataiye kya badalna hai.', hi: 'क्या यह सही है? "हाँ" लिखें, या बताएँ क्या बदलना है।', ta: 'இது சரியா? "ஆம்" என்று பதில் அளியுங்கள், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.' },
  rtoAsk: { en: 'Understood. Shall I cancel the delivery and send the parcel back? Reply YES to return it. If you still want it, tell me a day and time.', hinglish: 'Theek hai. Kya main delivery cancel karke parcel wapas bhej doon? HAAN likhiye. Agar parcel chahiye to din aur time bataiye.', hi: 'ठीक है। क्या मैं डिलीवरी रद्द करके पार्सल वापस भेज दूँ? "हाँ" लिखें। अगर पार्सल चाहिए तो दिन और समय बताइए।', ta: 'சரி. டெலிவரியை ரத்து செய்து பார்சலைத் திருப்பி அனுப்பவா? "ஆம்" என்று பதில் அளியுங்கள். பார்சல் வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள்.' },
  rtoAskNotOrdered: { en: 'Sorry about that. Someone at home may have ordered it. If nobody did, shall I send the parcel back? Reply YES to return it, or tell me a day and time to deliver.', hinglish: 'Sorry. Ho sakta hai ghar mein kisi aur ne order kiya ho. Agar nahi, to kya parcel wapas bhej doon? Wapas bhejne ke liye HAAN likhiye, ya delivery ka din aur time bataiye.', hi: 'क्षमा करें। हो सकता है घर में किसी और ने ऑर्डर किया हो। अगर नहीं, तो क्या पार्सल वापस भेज दूँ? वापस भेजने के लिए "हाँ" लिखें, या डिलीवरी का दिन और समय बताएँ।', ta: 'மன்னிக்கவும். வீட்டில் வேறு யாராவது ஆர்டர் செய்திருக்கலாம். இல்லையென்றால் பார்சலைத் திருப்பி அனுப்பவா? திருப்பி அனுப்ப "ஆம்" என்று சொல்லுங்கள், அல்லது டெலிவரி நாளும் நேரமும் சொல்லுங்கள்.' },
  noPromise: { en: "I can't offer a discount or refund. I can book another delivery, or send the parcel back.", hinglish: 'Main koi discount ya refund nahi de sakta. Main dobara delivery karwa sakta hoon, ya parcel wapas bhej sakta hoon.', hi: 'मैं कोई छूट या रिफंड नहीं दे सकता। मैं दोबारा डिलीवरी करवा सकता हूँ, या पार्सल वापस भेज सकता हूँ।', ta: 'என்னால் தள்ளுபடியோ பணத்தைத் திரும்பவோ தர முடியாது. மீண்டும் டெலிவரி ஏற்பாடு செய்யலாம், அல்லது பார்சலைத் திருப்பி அனுப்பலாம்.' },
  noPromiseAsk: { en: 'Which would you like?', hinglish: 'Aap kya chahenge?', hi: 'आप क्या चाहेंगे?', ta: 'எது வேண்டும்?' },
  offTopic: { en: 'I can only help with this delivery.', hinglish: 'Main sirf is delivery mein madad kar sakta hoon.', hi: 'मैं केवल इस डिलीवरी में मदद कर सकता हूँ।', ta: 'இந்த டெலிவரி தொடர்பாக மட்டுமே என்னால் உதவ முடியும்.' },
  unclear: { en: "Sorry, I didn't get that.", hinglish: 'Sorry, main samajh nahi paaya.', hi: 'क्षमा करें, मैं समझ नहीं पाया।', ta: 'மன்னிக்கவும், எனக்குப் புரியவில்லை.' },
  identity: { en: 'I am the automated Dellivery assistant, messaging about a parcel we could not deliver. I will never ask for an OTP or card details.', hinglish: 'Main Dellivery ka automated assistant hoon, aapke parcel ki delivery ke baare mein. Main kabhi OTP ya card details nahi maangta.', hi: 'मैं Dellivery का ऑटोमेटेड असिस्टेंट हूँ, आपके पार्सल की डिलीवरी के बारे में। मैं कभी OTP या कार्ड की जानकारी नहीं माँगता।', ta: 'நான் Dellivery-யின் தானியங்கி உதவியாளர், உங்கள் பார்சல் டெலிவரி பற்றி பேசுகிறேன். OTP அல்லது கார்டு விவரங்களை ஒருபோதும் கேட்க மாட்டேன்.' },
  status: { en: 'Your {brand} parcel ({item}) is with us. The last delivery attempt did not succeed.', hinglish: 'Aapka {brand} parcel ({item}) hamare paas hai. Pichli delivery ho nahi paayi.', hi: 'आपका {brand} पार्सल ({item}) हमारे पास है। पिछली डिलीवरी नहीं हो पाई।', ta: 'உங்கள் {brand} பார்சல் ({item}) எங்களிடம் உள்ளது. கடைசி டெலிவரி முயற்சி வெற்றி பெறவில்லை.' },
  codAsk: { en: 'No problem. Would you like a payment link to pay online? Or tell me a day and time and keep the cash ready.', hinglish: 'Koi baat nahi. Kya online payment ke liye link bhejein? Ya din aur time bataiye aur cash ready rakhiye.', hi: 'कोई बात नहीं। क्या ऑनलाइन भुगतान के लिए लिंक भेजें? या दिन और समय बताएँ और नकद तैयार रखें।', ta: 'பரவாயில்லை. ஆன்லைனில் செலுத்த லிங்க் அனுப்பவா? அல்லது நாளும் நேரமும் சொல்லுங்கள், பணத்தைத் தயாராக வைத்திருங்கள்.' },
  noPrepaid: { en: 'Online payment is not available for this order. Please keep the cash ready.', hinglish: 'Is order ke liye online payment available nahi hai. Please cash ready rakhiye.', hi: 'इस ऑर्डर के लिए ऑनलाइन भुगतान उपलब्ध नहीं है। कृपया नकद तैयार रखें।', ta: 'இந்த ஆர்டருக்கு ஆன்லைன் கட்டணம் இல்லை. பணத்தைத் தயாராக வைத்திருங்கள்.' },
  change: { en: 'No problem. What should I change?', hinglish: 'Koi baat nahi. Kya badalna hai?', hi: 'कोई बात नहीं। क्या बदलना है?', ta: 'பரவாயில்லை. என்ன மாற்ற வேண்டும்?' },
  done: { en: 'Done ✅', hinglish: 'Ho gaya ✅', hi: 'हो गया ✅', ta: 'முடிந்தது ✅' },
  dWhen: { en: 'Your delivery is booked for {day}, {slot}. Please keep your phone on.', hinglish: 'Aapki delivery {day}, {slot} ke liye book ho gayi hai. Please phone on rakhiye.', hi: 'आपकी डिलीवरी {day}, {slot} के लिए बुक हो गई है। कृपया फ़ोन चालू रखें।', ta: 'உங்கள் டெலிவரி {day}, {slot} பதிவு செய்யப்பட்டது. போனை ஆன் செய்து வைத்திருங்கள்.' },
  dAddr: { en: 'Your address is updated to: {addr}.', hinglish: 'Aapka address update ho gaya hai: {addr}.', hi: 'आपका पता अपडेट हो गया है: {addr}।', ta: 'உங்கள் முகவரி புதுப்பிக்கப்பட்டது: {addr}.' },
  dPay: { en: 'Your order is switched to online payment. Pay ₹{cod} here: {link}', hinglish: 'Aapka order online payment par switch ho gaya hai. ₹{cod} yahan pay kijiye: {link}', hi: 'आपका ऑर्डर ऑनलाइन भुगतान में बदल दिया गया है। ₹{cod} यहाँ चुकाएँ: {link}', ta: 'உங்கள் ஆர்டர் ஆன்லைன் கட்டணத்திற்கு மாற்றப்பட்டது. ₹{cod} இங்கே செலுத்துங்கள்: {link}' },
  dRto: { en: 'The delivery is cancelled and the parcel will go back to {brand}. You don\'t need to do anything.', hinglish: 'Delivery cancel ho gayi hai aur parcel {brand} ko wapas jaayega. Aapko kuch karne ki zaroorat nahi.', hi: 'डिलीवरी रद्द हो गई है और पार्सल {brand} को वापस जाएगा। आपको कुछ करने की ज़रूरत नहीं।', ta: 'டெலிவரி ரத்து செய்யப்பட்டது, பார்சல் {brand}-க்கு திரும்பும். நீங்கள் எதுவும் செய்யத் தேவையில்லை.' },
  nextWhen: { en: 'When should the courier come? For example: tomorrow evening.', hinglish: 'Courier kab aaye? Jaise: kal shaam.', hi: 'कूरियर कब आए? जैसे: कल शाम।', ta: 'கூரியர் எப்போது வரலாம்? உதாரணம்: நாளை மாலை.' },
  allSet: { en: "You're all set. Message us here if anything changes.", hinglish: 'Sab set hai. Kuch badle to yahan message kijiye.', hi: 'सब तय है। कुछ बदले तो यहाँ मैसेज करें।', ta: 'எல்லாம் தயார். ஏதாவது மாறினால் இங்கே தெரிவியுங்கள்.' },
  close: { en: 'Sorry for the trouble. I won\'t take any more of your time. If you need help with this parcel, the Dellivery support team is here for you.', hinglish: 'Pareshani ke liye sorry. Main aapka aur time nahi loonga. Is parcel mein madad chahiye to Dellivery support team aapke liye hai.', hi: 'असुविधा के लिए क्षमा करें। मैं आपका और समय नहीं लूँगा। इस पार्सल में मदद चाहिए तो Dellivery सपोर्ट टीम आपके लिए है।', ta: 'சிரமத்திற்கு மன்னிக்கவும். உங்கள் நேரத்தை மேலும் எடுக்க மாட்டேன். இந்த பார்சல் பற்றி உதவி வேண்டுமென்றால் Dellivery ஆதரவுக் குழு உதவும்.' },
  optOut: { en: "You're opted out. We won't message you again.", hinglish: 'Aap opt out ho gaye hain. Ab hum aapko message nahi karenge.', hi: 'आपको सूची से हटा दिया गया है। अब हम आपको मैसेज नहीं करेंगे।', ta: 'நீங்கள் விலக்கப்பட்டீர்கள். இனி உங்களுக்கு செய்தி அனுப்ப மாட்டோம்.' },
  human: { en: "I'm passing this to our team. Someone will reply to you here.", hinglish: 'Main yeh hamari support team ko de raha hoon. Ek team member aapko yahin reply karega.', hi: 'मैं यह हमारी सपोर्ट टीम को दे रहा हूँ। टीम का सदस्य आपको यहीं जवाब देगा।', ta: 'இதை எங்கள் ஆதரவுக் குழுவிடம் தருகிறேன். ஒருவர் இங்கேயே பதில் அளிப்பார்.' },
  saving: { en: 'I have noted this, but our system has not confirmed it yet. Our team will check it and message you here.', hinglish: 'Maine note kar liya hai, lekin system ne abhi confirm nahi kiya. Hamari team check karke yahin message karegi.', hi: 'मैंने नोट कर लिया है, लेकिन सिस्टम ने अभी पुष्टि नहीं की है। हमारी टीम जाँच कर यहीं मैसेज करेगी।', ta: 'குறித்துக்கொண்டேன், ஆனால் கணினி இன்னும் உறுதிப்படுத்தவில்லை. எங்கள் குழு சரிபார்த்து இங்கே தெரிவிக்கும்.' },
  reminder: { en: 'A quick reminder about your {brand} parcel. Tell us a day and time and we will deliver it. This is our only reminder.', hinglish: 'Aapke {brand} parcel ke baare mein ek reminder. Din aur time bata dijiye, hum deliver kar denge. Yeh hamara aakhri reminder hai.', hi: 'आपके {brand} पार्सल के बारे में एक रिमाइंडर। दिन और समय बताइए, हम डिलीवर कर देंगे। यह हमारा एकमात्र रिमाइंडर है।', ta: 'உங்கள் {brand} பார்சல் பற்றி ஒரு நினைவூட்டல். நாளும் நேரமும் சொல்லுங்கள், டெலிவரி செய்கிறோம். இது எங்கள் ஒரே நினைவூட்டல்.' },
} satisfies Record<string, T>;
export type Key = keyof typeof M;
export const say = (l: Lang, k: Key, v: Record<string, string> = {}) => fill(M[k][l], v);

export const addrText = (a: Address) => [a.line1, a.landmark && `(${a.landmark})`, a.city, a.pincode].filter(Boolean).join(', ').replace(', (', ' (');
export function describePlan(l: Lang, p: Plan, k: { addr: Key; pay: Key; when: Key }, v: Record<string, string>) {
  const out: string[] = [];
  if (p.address) out.push(say(l, k.addr, { ...v, addr: addrText(p.address) }));
  if (p.prepaid) out.push(say(l, k.pay, v));
  if (p.reattempt) out.push(say(l, k.when, { ...v, day: dayLabel(p.reattempt.date, l), slot: SLOT_NAME[l][p.reattempt.slot] }));
  return out;
}
